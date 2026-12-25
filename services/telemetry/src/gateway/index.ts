import { QUERY_PARAMS, type QueryName, type QueryResults } from "@contract/queries";
import { serve } from "@hono/node-server";

import { createLagReader, createPublisher } from "../broker";
import { databaseOf, type Dataset, EVENT_TOPICS, log, requireEnv } from "../platform";
import { answer, pipeline, rowsFrom } from "../queries";
import { createStore, erase, resetSimulation } from "../store";
import { createGateway } from "./app";

const publisher = createPublisher("gateway");
const writer = createStore("writer");
const reader = createStore("reader");
const lag = createLagReader();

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
  const [stored, waiting, deadLetters, size] = await Promise.all([
    pipeline(rowsFrom(reader, dataset), to),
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
    waiting: waiting[EVENT_TOPICS[dataset]],
    deadLetters,
    bytes: Number(size[0].bytes),
  };
}

const app = createGateway({
  keys: {
    app: requireEnv("TELEMETRY_GATEWAY_KEY"),
    simulator: process.env.TELEMETRY_SIMULATOR_KEY || undefined,
  },
  publish: publisher.publish,
  erase: (dataset, actors) => erase(writer, dataset, actors),
  resetSimulation: () => resetSimulation(writer),
  status,
  answer: (dataset, name: QueryName, params) =>
    name === "pipeline"
      ? pipelineAnswer(dataset, QUERY_PARAMS.pipeline.parse(params).to)
      : answer(reader, dataset, name, params),
});

const server = serve({ fetch: app.fetch, port: 8088, hostname: "0.0.0.0" }, () =>
  log("info", "gateway is listening")
);

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    // Requests already being answered finish first.
    server.close(async () => {
      await Promise.allSettled([publisher.close(), lag.close(), writer.close(), reader.close()]);
      process.exit(0);
    });
  });
}
