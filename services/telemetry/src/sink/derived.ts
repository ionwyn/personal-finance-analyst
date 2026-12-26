import { z } from "zod";

import { profileSchema, type Profile } from "../now";
import { type Dataset, DATASETS, DERIVED, derivedTopic } from "../platform";
import type { AlertMinute, Visit } from "../store";
import type { DeadLetter, RawMessage } from "./batch";

const count = z.int().min(0);

const visitSchema = z.object({
  actor: z.uuid(),
  started: z.int().positive(),
  ended: z.int().positive(),
  tabs: count,
  pages: count,
  events: count,
  troubles: count,
  seconds: count,
}) satisfies z.ZodType<Visit>;

const alertSchema = z.object({
  minute: z.int().positive(),
  kind: z.string().max(40),
  path: z.string().max(200),
  times: count,
  people: count,
  views: count,
  usual: z.number().min(0),
}) satisfies z.ZodType<AlertMinute>;

const SCHEMAS = { visits: visitSchema, alerts: alertSchema, profiles: profileSchema };

export type DerivedRows = Record<
  Dataset,
  { visits: Visit[]; alerts: AlertMinute[]; profiles: Profile[] }
>;

const TOPICS = new Map(
  DATASETS.flatMap((dataset) =>
    DERIVED.map((kind) => [derivedTopic(kind, dataset), { dataset, kind }] as const)
  )
);
export const DERIVED_TOPICS = [...TOPICS.keys()];

/** Turns Flink's messages into rows. One that can't be read is set aside. */
export function readDerived(messages: RawMessage[]) {
  const rows: DerivedRows = {
    live: { visits: [], alerts: [], profiles: [] },
    sim: { visits: [], alerts: [], profiles: [] },
  };
  const dead: DeadLetter[] = [];

  for (const message of messages) {
    const topic = TOPICS.get(message.topic);
    // An empty message says that Flink forgot this person. Valkey does that by itself.
    if (topic?.kind === "profiles" && !message.value?.length) continue;
    try {
      if (!topic) throw new Error("unknown topic");
      const row = SCHEMAS[topic.kind].parse(JSON.parse(message.value?.toString() ?? ""));
      (rows[topic.dataset][topic.kind] as (typeof row)[]).push(row);
    } catch (error) {
      const reason = error instanceof z.ZodError ? "breaks the contract" : "not JSON";
      dead.push({ message, reason: topic ? reason : "unknown topic" });
    }
  }
  return { rows, dead };
}
