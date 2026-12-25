import { type QueryName, querySchema } from "@contract/queries";
import { MAX_PLATFORM_BATCH, type PlatformEvent, platformEventSchema } from "@contract/schema";
import { verifyRequest } from "@contract/signing";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";

import {
  type ClientName,
  CLIENTS,
  type Dataset,
  describeError,
  EVENT_TOPICS,
  log,
  type QueuedEvent,
  SIGNATURE_HEADERS,
} from "../platform";

export type GatewayDependencies = {
  /** Callers without a key here can't call. */
  keys: Partial<Record<ClientName, string>>;
  /** Resolves once the broker has the messages safely. */
  publish: (messages: { topic: string; key: string; value: string }[]) => Promise<unknown>;
  erase: (dataset: Dataset, actors: string[]) => Promise<void>;
  resetSimulation: () => Promise<void>;
  status: (dataset: Dataset) => Promise<object>;
  /** Throws a ZodError when the values don't fit the question. */
  answer: (dataset: Dataset, name: QueryName, params: unknown) => Promise<unknown>;
  now?: () => number;
};

const eventsSchema = z.object({ events: z.array(z.unknown()).min(1).max(MAX_PLATFORM_BATCH) });
const eraseSchema = z.object({ actors: z.array(z.uuid()).min(1).max(1_000) });

const isClient = (name: string): name is ClientName => Object.hasOwn(CLIENTS, name);

type Env = { Variables: { client: ClientName; dataset: Dataset; body: unknown } };

export function createGateway(deps: GatewayDependencies) {
  const now = deps.now ?? Date.now;
  const app = new Hono<Env>();

  app.onError((error, c) => {
    log("error", "request failed", { path: c.req.path, error: describeError(error) });
    // The caller keeps its events and tries again later.
    return c.json({ error: "Unavailable" }, 503);
  });

  app.get("/health", (c) => c.json({ ok: true }));

  app.use("/v1/*", bodyLimit({ maxSize: 2 * 1024 * 1024 }), async (c, next) => {
    const client = c.req.header(SIGNATURE_HEADERS.client) ?? "";
    const key = isClient(client) ? deps.keys[client] : undefined;
    const body = await c.req.text();
    const { pathname, search } = new URL(c.req.url);
    const signed = {
      method: c.req.method,
      path: pathname + search,
      body,
      client,
      time: c.req.header(SIGNATURE_HEADERS.time) ?? "",
    };
    const signature = c.req.header(SIGNATURE_HEADERS.signature) ?? "";
    if (!isClient(client) || !key || !verifyRequest(key, signed, signature, now())) {
      return c.json({ error: "Unauthorized" }, 401);
    }

    c.set("client", client);
    c.set("dataset", CLIENTS[client]);
    if (body) {
      try {
        c.set("body", JSON.parse(body));
      } catch {
        return c.json({ error: "Not JSON" }, 400);
      }
    }
    return next();
  });

  /** Takes events in. Answers only when they are safe, so the caller can forget them. */
  app.post("/v1/events", async (c) => {
    const batch = eventsSchema.safeParse(c.get("body"));
    if (!batch.success) return c.json({ error: "Expected a list of events" }, 400);

    const received = now();
    const events = batch.data.events.flatMap((sent): PlatformEvent[] => {
      const { data } = platformEventSchema.safeParse(sent);
      return data ? [data] : [];
    });
    const rejected = batch.data.events.length - events.length;
    // Counted, not kept: an event that breaks the contract may hold something private.
    if (rejected > 0) log("warn", "events broke the contract", { rejected });

    if (events.length > 0) {
      const topic = EVENT_TOPICS[c.get("dataset")];
      await deps.publish(
        events.map((event) => ({
          topic,
          // One person's events share a partition, which keeps them in order.
          key: event.actor,
          value: JSON.stringify({ ...event, received } satisfies QueuedEvent),
        }))
      );
    }
    return c.json({ accepted: events.length, rejected });
  });

  app.post("/v1/erase", async (c) => {
    const parsed = eraseSchema.safeParse(c.get("body"));
    if (!parsed.success) return c.json({ error: "Expected a list of ids" }, 400);
    await deps.erase(c.get("dataset"), parsed.data.actors);
    return c.json({ erased: parsed.data.actors.length });
  });

  app.post("/v1/reset", async (c) => {
    if (c.get("client") !== "simulator") return c.json({ error: "Only for simulated data" }, 403);
    await deps.resetSimulation();
    return c.json({ ok: true });
  });

  /** Questions from the dashboards. The simulator only gets to ask about its own data. */
  app.post("/v1/query", async (c) => {
    const query = querySchema.safeParse(c.get("body"));
    if (!query.success) return c.json({ error: "Unknown question" }, 400);
    const { name, dataset, params } = query.data;
    if (c.get("client") === "simulator" && dataset !== "sim") {
      return c.json({ error: "Only for simulated data" }, 403);
    }
    try {
      return c.json(await deps.answer(dataset, name, params));
    } catch (error) {
      if (error instanceof z.ZodError) return c.json({ error: "These values don't fit" }, 400);
      throw error;
    }
  });

  app.get("/v1/status", async (c) => c.json(await deps.status(c.get("dataset"))));

  return app;
}
