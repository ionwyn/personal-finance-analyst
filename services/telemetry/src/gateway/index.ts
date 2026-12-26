import { QUERY_PARAMS, type QueryName, type QueryResults } from "@contract/queries";
import { serve } from "@hono/node-server";

import { createLagReader, createPublisher } from "../broker";
import { createNow } from "../now";
import { databaseOf, type Dataset, EVENT_TOPICS, log, requireEnv } from "../platform";
import { answer, live, pipeline, rowsFrom } from "../queries";
import { createStore, erase, resetSimulation } from "../store";
import { createGateway } from "./app";

const publisher = createPublisher("gateway");
const writer = createStore("writer");
const reader = createStore("reader");
const lag = createLagReader();
const now = createNow(requireEnv("VALKEY_URL"));

async function status(dataset: Dataset) {
  const [stored, waiting, deadLetters] = await Promise.all([
    reader
      .query({
        query: `SELECT count() AS events, uniqExact(actor) AS people,
                       toUnixTimestamp64Milli(max(at)) AS lastEventAt,
                       toUnixTimestamp64Milli(max(received)) AS lastReceivedAt
                FROM ${databaseOf(dataset)}.events FINAL`,
        format: "JSONEachRow",
      })
      .then((result) => result.json<Record<string, string>>()),
    lag.read(),
    lag.deadLetters(),
  ]);
  const counts = Object.entries(stored[0]).map(([name, value]) => [name, Number(value)]);
  return { ...Object.fromEntries(counts), waiting: waiting[EVENT_TOPICS[dataset]], deadLetters };
}

/** How the platform itself is doing: part from the queue, part from the tables. */
async function pipelineAnswer(dataset: Dataset, to: number): Promise<QueryResults["pipeline"]> {
  const [stored, processing, waiting, deadLetters, size] = await Promise.all([
    pipeline(rowsFrom(reader, dataset), to),
    isProcessing(dataset),
    lag.read(),
    lag.deadLetters(),
    // The reader may only see the events, not how they are stored.
    writer
      .query({
        query: `SELECT sum(bytes_on_disk) AS bytes FROM system.parts
                WHERE active AND database = {database: String}`,
        query_params: { database: databaseOf(dataset) },
        format: "JSONEachRow",
      })
      .then((result) => result.json<{ bytes: string }>()),
  ]);
  return {
    ...stored,
    processing,
    waiting: waiting[EVENT_TOPICS[dataset]],
    deadLetters,
    bytes: Number(size[0].bytes),
  };
}

/** Flink is optional, so not finding it is an ordinary answer. */
async function isProcessing(dataset: Dataset) {
  try {
    const response = await fetch(`${process.env.FLINK_URL}/jobs/overview`, {
      signal: AbortSignal.timeout(1_000),
    });
    const { jobs } = (await response.json()) as { jobs: { name: string; state: string }[] };
    return jobs.some((job) => job.name === `telemetry.${dataset}` && job.state === "RUNNING");
  } catch {
    return false;
  }
}

async function liveAnswer(dataset: Dataset, to: number): Promise<QueryResults["live"]> {
  const [stored, processing, people] = await Promise.all([
    live(rowsFrom(reader, dataset), to),
    isProcessing(dataset),
    now.whoIsHere(dataset, to - 5 * 60_000),
  ]);
  const pages = Map.groupBy(people, (person) => person.path);
  return {
    ...stored,
    processing,
    people: people.length,
    pages: [...pages]
      .map(([path, list]) => ({ path, people: list.length }))
      .sort((a, b) => b.people - a.people || a.path.localeCompare(b.path)),
  };
}

const app = createGateway({
  keys: {
    app: requireEnv("TELEMETRY_GATEWAY_KEY"),
    simulator: process.env.TELEMETRY_SIMULATOR_KEY || undefined,
  },
  publish: publisher.publish,
  erase: async (dataset, actors) => {
    await Promise.all([erase(writer, dataset, actors), now.forget(dataset, actors)]);
  },
  resetSimulation: async () => {
    await Promise.all([resetSimulation(writer), now.clear("sim")]);
  },
  status,
  answer: (dataset, name: QueryName, params) => {
    if (name === "pipeline") return pipelineAnswer(dataset, QUERY_PARAMS.pipeline.parse(params).to);
    if (name === "live") return liveAnswer(dataset, QUERY_PARAMS.live.parse(params).to);
    return answer(reader, dataset, name, params);
  },
});

const server = serve({ fetch: app.fetch, port: 8088, hostname: "0.0.0.0" }, () =>
  log("info", "gateway is listening")
);

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    // Requests already being answered finish first.
    server.close(async () => {
      now.close();
      await Promise.allSettled([publisher.close(), lag.close(), writer.close(), reader.close()]);
      process.exit(0);
    });
  });
}
