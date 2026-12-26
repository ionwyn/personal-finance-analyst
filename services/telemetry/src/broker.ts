import {
  Admin,
  Consumer,
  ListOffsetTimestamps,
  type MessageToProduce,
  ProduceAcks,
  Producer,
  stringSerializers,
} from "@platformatic/kafka";

import {
  DATASETS,
  DEAD_LETTERS,
  derivedTopic,
  EVENT_TOPICS,
  requireEnv,
  SINK_GROUP,
} from "./platform";

const connection = (clientId: string) => ({
  clientId,
  bootstrapBrokers: requireEnv("KAFKA_BROKERS").split(","),
});

export type OutgoingMessage = MessageToProduce<string, string, string, string>;

export function createPublisher(clientId: string) {
  const producer = new Producer({
    ...connection(clientId),
    serializers: stringSerializers,
    // Returns only once the broker has the messages safely.
    acks: ProduceAcks.ALL,
    compression: "zstd",
    autocreateTopics: false,
  });
  return {
    publish: (messages: OutgoingMessage[]) => producer.send({ messages }),
    close: () => producer.close(),
  };
}

export type Publisher = ReturnType<typeof createPublisher>;

const HOUR = 3_600_000;
const MB = 1024 * 1024;

const EVENT_PARTITIONS = 6;

const TOPICS = [
  ...DATASETS.map((dataset) => ({
    name: EVENT_TOPICS[dataset],
    partitions: EVENT_PARTITIONS,
    // The size limit is per partition: at most 384 MB of disk for each topic.
    keep: { hours: 7 * 24, bytes: 64 * MB },
  })),
  ...DATASETS.flatMap((dataset) => [
    {
      name: derivedTopic("visits", dataset),
      partitions: 1,
      keep: { hours: 7 * 24, bytes: 32 * MB },
    },
    {
      name: derivedTopic("alerts", dataset),
      partitions: 1,
      keep: { hours: 7 * 24, bytes: 16 * MB },
    },
    // Only the latest line about each person matters, and only for half an hour.
    { name: derivedTopic("profiles", dataset), partitions: 1, keep: { hours: 1, bytes: 32 * MB } },
  ]),
  { name: DEAD_LETTERS, partitions: 1, keep: { hours: 7 * 24, bytes: 32 * MB } },
];

export async function createTopics() {
  const admin = new Admin(connection("setup"));
  try {
    const existing = new Set(await admin.listTopics());
    for (const { name, partitions, keep } of TOPICS.filter((topic) => !existing.has(topic.name))) {
      await admin.createTopics({
        topics: [name],
        partitions,
        replicas: 1,
        configs: [
          { name: "retention.ms", value: String(keep.hours * HOUR) },
          { name: "retention.bytes", value: String(keep.bytes) },
          { name: "segment.bytes", value: String(16 * MB) },
          // Confirms messages once they're on disk, not while they're still in memory.
          { name: "write.caching", value: "false" },
        ],
      });
    }
  } finally {
    await admin.close();
  }
}

export const createConsumer = (groupId: string) =>
  new Consumer({ ...connection(groupId), groupId, autocreateTopics: false });

/** How many messages each topic still has waiting for the sink. */
export function createLagReader() {
  const consumer = createConsumer(SINK_GROUP);
  const topics = Object.values(EVENT_TOPICS);

  return {
    async read(): Promise<Record<string, number>> {
      const partitions = Array.from({ length: EVENT_PARTITIONS }, (_, partition) => partition);
      const [ends, starts, done] = await Promise.all([
        consumer.listOffsets({ topics }),
        consumer.listOffsets({ topics, timestamp: ListOffsetTimestamps.EARLIEST }),
        consumer.listCommittedOffsets({
          topics: topics.map((topic) => ({ topic, partitions })),
        }),
      ]);
      return Object.fromEntries(
        topics.map((topic) => {
          const waiting = (ends.get(topic) ?? []).map((end, partition) => {
            const committed = done.get(topic)?.[partition] ?? -1n;
            // Nothing committed yet: everything still in the topic is waiting.
            const from = committed < 0n ? (starts.get(topic)?.[partition] ?? 0n) : committed;
            return Number(end > from ? end - from : 0n);
          });
          return [topic, waiting.reduce((sum, count) => sum + count, 0)];
        })
      );
    },
    /** How many messages the sink has given up on, of those still kept. */
    async deadLetters() {
      const [ends, starts] = await Promise.all([
        consumer.listOffsets({ topics: [DEAD_LETTERS] }),
        consumer.listOffsets({ topics: [DEAD_LETTERS], timestamp: ListOffsetTimestamps.EARLIEST }),
      ]);
      return Number((ends.get(DEAD_LETTERS)?.[0] ?? 0n) - (starts.get(DEAD_LETTERS)?.[0] ?? 0n));
    },
    close: () => consumer.close(),
  };
}
