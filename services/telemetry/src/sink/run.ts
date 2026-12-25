import type { MessagesBatch } from "@platformatic/kafka";
import { setTimeout as sleep } from "node:timers/promises";

import { createConsumer, type Publisher } from "../broker";
import { DEAD_LETTERS, describeError, log } from "../platform";
import type { DeadLetter } from "./batch";
import { createBuffer } from "./buffer";

type Options = {
  group: string;
  topics: string[];
  /** Stores what it can read and returns the rest. Has to be safe to repeat. */
  store: (messages: MessagesBatch["messages"]) => Promise<DeadLetter[]>;
  deadLetters: Publisher;
  stopping: AbortSignal;
};

/**
 * Reads topics and stores what is in them, until told to stop. Progress is saved only
 * after everything is stored, so a crash in between means storing some of it again.
 */
export async function runSink({ group, topics, store, deadLetters, stopping }: Options) {
  /** Keeps trying while a store is away. The messages are safe in the queue meanwhile. */
  async function untilDone<T>(work: () => Promise<T>): Promise<T> {
    for (let wait = 500; ; wait = Math.min(wait * 2, 30_000)) {
      try {
        return await work();
      } catch (error) {
        if (stopping.aborted) throw error;
        log("warn", "could not store, trying again", { group, wait, error: describeError(error) });
        await sleep(wait, undefined, { signal: stopping });
      }
    }
  }

  async function write(batches: MessagesBatch[]) {
    const dead = await untilDone(() => store(batches.flatMap((batch) => batch.messages)));
    if (dead.length > 0) {
      log("warn", "unreadable messages set aside", { group, count: dead.length });
      await untilDone(() =>
        deadLetters.publish(
          dead.map(({ message, reason }) => ({
            topic: DEAD_LETTERS,
            value: message.value?.toString() ?? "",
            headers: { reason, from: `${message.topic}/${message.partition}/${message.offset}` },
          }))
        )
      );
    }

    // The last batch of each partition covers the ones before it.
    const last = new Map(batches.map((batch) => [`${batch.topic}/${batch.partition}`, batch]));
    for (const batch of last.values()) {
      // A partition that moved to another sink is that sink's to finish.
      await Promise.resolve(batch.commit()).catch((error) =>
        log("warn", "could not save progress", { group, error: describeError(error) })
      );
    }
  }

  const buffer = createBuffer<MessagesBatch>({
    maxItems: 20_000,
    maxWaitMs: 1_000,
    sizeOf: (batch) => batch.messages.length,
    write,
  });

  const consumer = createConsumer(group);
  const stream = await consumer.consume({
    topics,
    autocommit: false,
    mode: "committed",
    fallbackMode: "earliest",
    batch: 1_000,
    maxWaitTime: 500,
    // After a crash, the next sink takes over this soon. The default is a minute.
    sessionTimeout: 10_000,
    heartbeatInterval: 2_000,
  });
  stopping.addEventListener("abort", () => void stream.close(), { once: true });

  log("info", "sink is reading", { group });
  try {
    for await (const batch of stream) await buffer.add(batch);
  } catch (error) {
    if (!stopping.aborted) throw error;
  }
  await buffer.flush().catch(() => {});
  await consumer.close(true).catch(() => {});
}
