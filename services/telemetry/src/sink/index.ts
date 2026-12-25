import type { MessagesBatch } from "@platformatic/kafka";
import { setTimeout as sleep } from "node:timers/promises";

import { createConsumer, createPublisher } from "../broker";
import { DEAD_LETTERS, describeError, EVENT_TOPICS, log, SINK_GROUP } from "../platform";
import { createStore, storeEvents } from "../store";
import { readMessages } from "./batch";
import { createBuffer } from "./buffer";

// ─── Queue → ClickHouse ─────────────────────────────────────────────────────
// Progress is saved only after the events are stored. If this stops in between, the
// same events are read and stored again, and the table keeps one row for each id.

const store = createStore("writer");
const deadLetters = createPublisher("sink");
const consumer = createConsumer(SINK_GROUP);
const stopping = new AbortController();

/** Keeps trying while ClickHouse is away. The events are safe in the queue meanwhile. */
async function untilStored(work: () => Promise<void>) {
  for (let wait = 500; ; wait = Math.min(wait * 2, 30_000)) {
    try {
      return await work();
    } catch (error) {
      if (stopping.signal.aborted) throw error;
      log("warn", "could not store events, trying again", { wait, error: describeError(error) });
      await sleep(wait, undefined, { signal: stopping.signal });
    }
  }
}

async function write(batches: MessagesBatch[]) {
  const { rows, dead } = readMessages(batches.flatMap((batch) => batch.messages));

  await untilStored(async () => {
    for (const [dataset, list] of rows) await storeEvents(store, dataset, list);
  });
  if (dead.length > 0) {
    log("warn", "unreadable messages set aside", { count: dead.length });
    await untilStored(async () => {
      await deadLetters.publish(
        dead.map(({ message, reason }) => ({
          topic: DEAD_LETTERS,
          value: message.value?.toString() ?? "",
          headers: { reason, from: `${message.topic}/${message.partition}/${message.offset}` },
        }))
      );
    });
  }

  // The last batch of each partition covers the ones before it.
  const last = new Map(batches.map((batch) => [`${batch.topic}/${batch.partition}`, batch]));
  for (const batch of last.values()) {
    // A partition that moved to another sink is that sink's to finish.
    await Promise.resolve(batch.commit()).catch((error) =>
      log("warn", "could not save progress", { error: describeError(error) })
    );
  }
}

const buffer = createBuffer<MessagesBatch>({
  maxItems: 20_000,
  maxWaitMs: 1_000,
  sizeOf: (batch) => batch.messages.length,
  write,
});

const stream = await consumer.consume({
  topics: Object.values(EVENT_TOPICS),
  autocommit: false,
  mode: "committed",
  fallbackMode: "earliest",
  batch: 1_000,
  maxWaitTime: 500,
  // After a crash, the next sink takes over this soon. The default is a minute.
  sessionTimeout: 10_000,
  heartbeatInterval: 2_000,
});

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    stopping.abort();
    void stream.close();
  });
}

log("info", "sink is reading");
try {
  for await (const batch of stream) await buffer.add(batch);
} catch (error) {
  if (!stopping.signal.aborted) {
    // Docker starts it again, and it carries on from the last saved progress.
    log("error", "sink stopped", { error: describeError(error) });
    process.exit(1);
  }
}
await buffer.flush().catch(() => {});
await Promise.allSettled([consumer.close(true), deadLetters.close(), store.close()]);
process.exit(0);
