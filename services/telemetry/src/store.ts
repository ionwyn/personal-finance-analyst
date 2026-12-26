import { type ClickHouseClient, createClient } from "@clickhouse/client";
import type { UsageEventName } from "@contract/events";
import { readFile } from "node:fs/promises";

import { databaseOf, type Dataset, DATASETS, type QueuedEvent, requireEnv } from "./platform";

// ─── ClickHouse ─────────────────────────────────────────────────────────────

export function createStore(user: "writer" | "reader"): ClickHouseClient {
  return createClient({
    url: requireEnv("CLICKHOUSE_URL"),
    username: user,
    password: requireEnv(
      user === "writer" ? "CLICKHOUSE_WRITER_PASSWORD" : "CLICKHOUSE_READER_PASSWORD"
    ),
    request_timeout: 30_000,
    // Nothing private is in an event, but there's no reason to log queries either.
    log: { level: 127 },
  });
}

export async function createTables(store: ClickHouseClient, schemaPath: string) {
  const schema = (await readFile(schemaPath, "utf8")).replace(/^\s*--.*$/gm, "");
  const statements = schema.split(/;\s*$/m).filter((statement) => statement.trim());
  for (const dataset of DATASETS) {
    const database = databaseOf(dataset);
    await store.command({ query: `CREATE DATABASE IF NOT EXISTS ${database}` });
    for (const statement of statements) {
      await store.command({ query: statement.replaceAll("{database}", database) });
    }
  }
}

/** A row of the `events` table. Times are text: ClickHouse reads a bare number as seconds. */
export type EventRow = Omit<QueuedEvent, "props" | "at" | "received"> & {
  at: string;
  received: string;
  target: string;
  detail: string;
  value: number;
  scroll: number;
};

type Columns = { target?: string; detail?: string; value?: number; scroll?: number };
type Props = Record<string, string | number>;
const text = (value: unknown) => String(value ?? "");

/** Which column each property goes in. Typed so that a new event can't be forgotten. */
const COLUMNS: Record<UsageEventName, (props: Props) => Columns> = {
  page_view: () => ({}),
  page_left: (p) => ({ value: Number(p.seconds), scroll: Number(p.scroll) }),
  web_vital: (p) => ({ target: text(p.metric), value: Number(p.value) }),
  feature_used: (p) => ({ target: text(p.feature) }),
  widget_seen: (p) => ({ target: text(p.widget) }),
  form_step: (p) => ({ target: text(p.form), detail: text(p.step) }),
  rage_click: (p) => ({ target: text(p.on) }),
  dead_click: (p) => ({ target: text(p.on) }),
  error_seen: (p) => ({ target: text(p.kind) }),
  palette_opened: () => ({}),
  assistant_asked: (p) => ({ target: text(p.mode), detail: text(p.model) }),
  assistant_rated: (p) => ({ target: text(p.rating), detail: text(p.model) }),
  insight_opened: (p) => ({ target: text(p.kind) }),
  insight_dismissed: (p) => ({ target: text(p.kind) }),
  plan_changed: (p) => ({ target: text(p.section) }),
  export_downloaded: (p) => ({ target: text(p.dataset) }),
  experiment_seen: (p) => ({
    target: text(p.experiment),
    detail: text(p.variant),
    value: Number(p.run),
  }),
};

/** "2026-12-25 22:59:14.123", in UTC. */
const timeText = (time: number) => new Date(time).toISOString().replace("T", " ").replace("Z", "");

export function toRow({ props, at, received, ...event }: QueuedEvent): EventRow {
  return {
    ...event,
    at: timeText(at),
    received: timeText(received),
    target: "",
    detail: "",
    value: 0,
    scroll: 0,
    ...COLUMNS[event.name](props),
  };
}

/** What someone did in one go, in whichever tabs. Worked out by Flink. */
export type Visit = {
  actor: string;
  started: number;
  ended: number;
  tabs: number;
  pages: number;
  events: number;
  troubles: number;
  seconds: number;
};

/** One minute in which a page was much worse than in the hour before. No people in it. */
export type AlertMinute = {
  minute: number;
  kind: string;
  path: string;
  times: number;
  people: number;
  views: number;
  usual: number;
};

/** Tables with rows about a single person, which "Delete" has to clear. */
const PERSONAL_TABLES = ["events", "visits"] as const;
type PersonalTable = (typeof PERSONAL_TABLES)[number];

/** Deletes what is stored about these ids and remembers not to store them again. */
export async function erase(store: ClickHouseClient, dataset: Dataset, actors: string[]) {
  const database = databaseOf(dataset);
  // In this order. A batch being stored right now looks for erased ids afterwards, so
  // it either lands before the deletion or finds the id and deletes its own rows.
  await store.insert({
    table: `${database}.erased`,
    values: actors.map((actor) => ({ actor, at: Math.floor(Date.now() / 1000) })),
    format: "JSONEachRow",
  });
  await deleteActors(store, dataset, actors);
}

async function deleteActors(store: ClickHouseClient, dataset: Dataset, actors: string[]) {
  for (const table of PERSONAL_TABLES) {
    await store.command({
      query: `DELETE FROM ${databaseOf(dataset)}.${table} WHERE actor IN {actors: Array(UUID)}`,
      query_params: { actors },
    });
  }
}

/** Stores rows, then takes out any that belong to someone who has since been erased. */
async function storePersonal(
  store: ClickHouseClient,
  dataset: Dataset,
  table: PersonalTable,
  rows: { actor: string }[]
) {
  const database = databaseOf(dataset);
  await store.insert({ table: `${database}.${table}`, values: rows, format: "JSONEachRow" });

  const actors = [...new Set(rows.map((row) => row.actor))];
  const result = await store.query({
    // Not "AS actor": ClickHouse would then compare the text with the ids, and find none.
    query: `SELECT DISTINCT toString(actor) AS id FROM ${database}.erased
            WHERE actor IN {actors: Array(UUID)}`,
    query_params: { actors },
    format: "JSONEachRow",
  });
  const erased = (await result.json<{ id: string }>()).map((row) => row.id);
  if (erased.length > 0) await deleteActors(store, dataset, erased);
}

export const storeEvents = (store: ClickHouseClient, dataset: Dataset, rows: EventRow[]) =>
  storePersonal(store, dataset, "events", rows);

export const storeVisits = (store: ClickHouseClient, dataset: Dataset, visits: Visit[]) =>
  storePersonal(
    store,
    dataset,
    "visits",
    visits.map(({ started, ended, ...visit }) => ({
      ...visit,
      started: timeText(started),
      ended: timeText(ended),
    }))
  );

export async function storeAlerts(store: ClickHouseClient, dataset: Dataset, rows: AlertMinute[]) {
  await store.insert({
    table: `${databaseOf(dataset)}.alerts`,
    // In whole seconds, which is how ClickHouse reads a number for a DateTime.
    values: rows.map((row) => ({ ...row, minute: Math.round(row.minute / 1000) })),
    format: "JSONEachRow",
  });
}

/**
 * Empties the simulator's tables. There is no such function for real people's data. The
 * same seed makes the same people, so earlier deletions have to be forgotten as well.
 */
export async function resetSimulation(store: ClickHouseClient) {
  for (const table of ["events", "daily", "visits", "alerts", "erased"]) {
    await store.command({ query: `TRUNCATE TABLE ${databaseOf("sim")}.${table}` });
  }
}
