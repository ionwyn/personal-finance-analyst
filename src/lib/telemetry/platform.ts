import { logger, safeError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { EVENT_VERSION } from "@/lib/telemetry/contract/events";
import { MAX_PLATFORM_BATCH, type PlatformEvent } from "@/lib/telemetry/contract/schema";
import { signRequest } from "@/lib/telemetry/contract/signing";

// ─── Sending events on to the event platform (services/telemetry) ───────────
// Events are always saved in this database first. They stay marked as waiting until
// the platform confirms it has them, so it can be off for days without losing any.
// Sending one twice is harmless: the platform keeps one of each id.

export function isPlatformConfigured() {
  return Boolean(process.env.TELEMETRY_GATEWAY_URL && process.env.TELEMETRY_GATEWAY_KEY);
}

export class PlatformUnavailable extends Error {
  name = "PlatformUnavailable";
}

export async function callPlatform<T>(
  method: "GET" | "POST",
  path: string,
  payload?: object,
  timeoutMs = 5_000
): Promise<T> {
  const url = (process.env.TELEMETRY_GATEWAY_URL ?? "").replace(/\/$/, "");
  const key = process.env.TELEMETRY_GATEWAY_KEY;
  if (!url || !key) throw new PlatformUnavailable("not configured");

  const body = payload ? JSON.stringify(payload) : "";
  let response: Response;
  try {
    response = await fetch(url + path, {
      method,
      body: body || undefined,
      headers: {
        "Content-Type": "application/json",
        ...signRequest(key, { method, path, body, client: "app" }),
      },
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new PlatformUnavailable("no answer", { cause: error });
  }
  if (!response.ok) throw new PlatformUnavailable(`answered ${response.status}`);
  return (await response.json()) as T;
}

/** Sends the oldest waiting events. Returns how many there were. */
async function sendWaitingEvents(limit: number, timeoutMs?: number) {
  const waiting = await prisma.usageEvent.findMany({
    where: {
      forwardedAt: null,
      version: EVENT_VERSION,
      // Someone who has turned tracking off doesn't expect their events to travel.
      actor: { enabled: true },
    },
    orderBy: { createdAt: "asc" },
    take: limit,
  });
  if (waiting.length === 0) return 0;

  const events = waiting.map((event) => ({
    id: event.id,
    v: event.version,
    actor: event.actorId,
    session: event.sessionId,
    seq: event.seq,
    at: event.occurredAt.getTime(),
    device: event.device,
    name: event.name,
    path: event.path,
    props: event.props,
  })) as PlatformEvent[];
  const { rejected } = await callPlatform<{ rejected: number }>(
    "POST",
    "/v1/events",
    { events },
    timeoutMs
  );
  // Also marked as sent, because sending them again would only be refused again.
  if (rejected > 0) logger.warn({ rejected }, "event platform refused events");

  await prisma.usageEvent.updateMany({
    where: { id: { in: waiting.map((event) => event.id) } },
    data: { forwardedAt: new Date() },
  });
  return waiting.length;
}

/** Passes on requests to delete someone's events. Returns how many there were. */
async function sendErasures() {
  const requests = await prisma.telemetryErasure.findMany({ take: 1_000 });
  if (requests.length === 0) return 0;
  const actors = requests.map((request) => request.actorId);
  await callPlatform("POST", "/v1/erase", { actors }, 30_000);
  await prisma.telemetryErasure.deleteMany({ where: { actorId: { in: actors } } });
  return requests.length;
}

/**
 * Sends everything that is waiting. Used by the daily job and `npm run telemetry:drain`.
 * Throws `PlatformUnavailable` when the platform doesn't answer.
 */
export async function drainToPlatform({ maxBatches = Infinity } = {}) {
  let events = 0;
  for (let batch = 0; batch < maxBatches; batch += 1) {
    const sent = await sendWaitingEvents(MAX_PLATFORM_BATCH, 15_000);
    events += sent;
    if (sent < MAX_PLATFORM_BATCH) break;
  }
  // Last, so that an id sent a moment ago is deleted as well.
  return { events, erasures: await sendErasures() };
}

/**
 * Marks every event as waiting again. For a platform that lost its data or has moved:
 * this database keeps events just as long as the platform does.
 */
export async function sendAllAgain() {
  const { count } = await prisma.usageEvent.updateMany({
    where: { forwardedAt: { not: null } },
    data: { forwardedAt: null },
  });
  return count;
}

/** After a failure, requests from people using the app leave the platform alone for a while. */
const PAUSE_MS = 60_000;
let pausedUntil = 0;

/** Sends what just came in, plus a little of any backlog. Never throws. */
export async function forwardSoon(now = Date.now()) {
  if (!isPlatformConfigured() || now < pausedUntil) return;
  try {
    await sendWaitingEvents(200, 3_000);
    await sendErasures();
  } catch (error) {
    pausedUntil = now + PAUSE_MS;
    logger.warn({ error: safeError(error) }, "event platform unavailable, events will wait");
  }
}
