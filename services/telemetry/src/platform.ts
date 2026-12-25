import type { Dataset } from "@contract/queries";
import type { PlatformEvent } from "@contract/schema";
import { SIGNATURE_HEADERS } from "@contract/signing";

// ─── Names that every part of the platform shares ───────────────────────────

// Real people and made-up ones never share a topic or a table.
export { type Dataset, DATASETS } from "@contract/queries";

export const EVENT_TOPICS: Record<Dataset, string> = {
  live: "events.live.v1",
  sim: "events.sim.v1",
};

/** What Flink makes of the events. See flink/jobs.sql. */
export const DERIVED = ["visits", "alerts", "profiles"] as const;
export type Derived = (typeof DERIVED)[number];
export const derivedTopic = (kind: Derived, dataset: Dataset) => `${kind}.${dataset}.v1`;

/** Messages the sink couldn't read, kept as they were for a person to look at. */
export const DEAD_LETTERS = "events.dlq.v1";

export const SINK_GROUP = "sink.v1";
export const DERIVED_GROUP = "sink.derived.v1";

export const databaseOf = (dataset: Dataset) => `bi_${dataset}`;

/**
 * Who may call the gateway. The key decides where events go, not the request, so
 * the simulator has no way to write among real people's events.
 */
export const CLIENTS = { app: "live", simulator: "sim" } as const satisfies Record<string, Dataset>;
export type ClientName = keyof typeof CLIENTS;

/** An event on its way from the gateway to everything that reads the topics. */
export type QueuedEvent = PlatformEvent & { received: number };

export { SIGNATURE_HEADERS };

export function requireEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

/** One JSON object per line, so logs can be searched. Never the content of an event. */
export function log(level: "info" | "warn" | "error", message: string, fields: object = {}) {
  console.log(JSON.stringify({ time: new Date().toISOString(), level, message, ...fields }));
}

export const describeError = (error: unknown) =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error);
