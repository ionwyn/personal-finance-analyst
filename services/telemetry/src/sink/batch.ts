import { platformEventSchema } from "@contract/schema";
import { z } from "zod";

import { type Dataset, DATASETS, EVENT_TOPICS } from "../platform";
import { type EventRow, toRow } from "../store";

export type RawMessage = { topic: string; partition: number; offset: bigint; value: Buffer | null };
export type DeadLetter = { message: RawMessage; reason: string };

const receivedSchema = z.object({ received: z.int().positive() });

/** Turns raw messages into rows. One that can't be read is set aside, not retried for ever. */
export function readMessages(messages: RawMessage[]) {
  const rows = new Map<Dataset, EventRow[]>();
  const dead: DeadLetter[] = [];

  for (const message of messages) {
    const dataset = DATASETS.find((name) => EVENT_TOPICS[name] === message.topic);
    if (!dataset) {
      dead.push({ message, reason: "unknown topic" });
      continue;
    }
    let sent: unknown;
    try {
      sent = JSON.parse(message.value?.toString() ?? "");
    } catch {
      dead.push({ message, reason: "not JSON" });
      continue;
    }
    const { received, ...rest } = Object(sent);
    const event = platformEventSchema.safeParse(rest);
    const stamp = receivedSchema.safeParse({ received });
    if (!event.success || !stamp.success) {
      dead.push({ message, reason: "breaks the contract" });
      continue;
    }
    const list = rows.get(dataset) ?? [];
    list.push(toRow({ ...event.data, ...stamp.data }));
    rows.set(dataset, list);
  }
  return { rows, dead };
}
