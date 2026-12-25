import { createHash } from "node:crypto";

import { Prisma } from "@prisma/client";

import { logger, safeError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import {
  type Device,
  USAGE_RETENTION_DAYS,
  type UsageEventName,
  WEB_VITALS,
  type WebVitalName,
} from "@/lib/telemetry/contract/events";
import { normalizePath } from "@/lib/telemetry/contract/paths";
import { type BrowserBatch, browserEventSchema, occurredAt } from "@/lib/telemetry/contract/schema";

/** An event the server has checked and is ready to store or pass on. */
export type UsageRecord = {
  id: string;
  version: number;
  seq: number;
  occurredAt: Date;
  sessionId: string;
  device: Device;
  name: UsageEventName;
  path: string;
  props: Record<string, string | number>;
};

/**
 * The browser's id for a session outlives "Delete", so on its own it could tie new
 * events to copies of old ones held elsewhere. Mixed with the person's id, which
 * "Delete" replaces, it can't.
 */
function privateSession(actorId: string, session: string) {
  return createHash("sha256").update(`${actorId}:${session}`).digest("hex").slice(0, 32);
}

/** Checks what a browser sent. Events that break the contract are left out and counted. */
export function readBatch(actorId: string, batch: BrowserBatch, receivedAt: number) {
  const records = batch.events.flatMap((sent): UsageRecord[] => {
    const { data: event } = browserEventSchema.safeParse(sent);
    if (!event) return [];
    return [
      {
        id: event.id,
        version: batch.v,
        seq: event.seq,
        occurredAt: occurredAt(event, batch.sentAt, receivedAt),
        sessionId: privateSession(actorId, event.session),
        device: batch.device,
        name: event.name,
        // The browser already normalizes, but the browser isn't trusted.
        path: normalizePath(event.path),
        props: event.props,
      },
    ];
  });
  return { records, rejected: batch.events.length - records.length };
}

/** Who a batch belongs to. `actorId` comes from `getActorId`, never from the browser. */
export type UsageOwner = { tenantId: string; actorId: string };

/** Stores each event once, however often it is sent. False when the person is gone. */
export async function recordUsage(owner: UsageOwner, records: UsageRecord[]) {
  try {
    await prisma.usageEvent.createMany({
      data: records.map((record) => ({ ...owner, ...record })),
      skipDuplicates: true,
    });
    return true;
  } catch (error) {
    // Their data was erased while this batch was on its way, and the id with it.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      return false;
    }
    throw error;
  }
}

/** Deletes usage events past their retention period. Called by the daily cron. */
export async function pruneUsage(now: Date = new Date()) {
  const cutoff = new Date(now.getTime() - USAGE_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const older = { createdAt: { lt: cutoff } };
  const { count } = await prisma.usageEvent.deleteMany({ where: older });
  // The event platform has dropped those people's events by now as well.
  await prisma.telemetryErasure.deleteMany({ where: older });
  return count;
}

// ─── Copies that leave this database ────────────────────────────────────────

export function isPostHogConfigured() {
  return Boolean(process.env.POSTHOG_KEY);
}

/** Who else receives usage data here. Shown to people before they agree. */
export type UsageRecipients = { vercel: boolean; postHog: boolean };

export function getUsageRecipients(): UsageRecipients {
  // Vercel's scripts only exist on Vercel; elsewhere they would just 404.
  return { vercel: Boolean(process.env.VERCEL), postHog: isPostHogConfigured() };
}

/**
 * Sends the same allowlisted events to PostHog when a key is set. This happens
 * on the server, so PostHog never sees the visitor's IP address or browser, and
 * the person appears only as their random id.
 */
export async function forwardToPostHog(actorId: string, records: UsageRecord[]) {
  const apiKey = process.env.POSTHOG_KEY;
  if (!apiKey) return;

  const host = (process.env.POSTHOG_HOST || "https://us.i.posthog.com").replace(/\/$/, "");

  try {
    const response = await fetch(`${host}/batch/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: apiKey,
        batch: records.map((record) => ({
          // PostHog also stores an event once per id.
          uuid: record.id,
          event: record.name === "page_view" ? "$pageview" : record.name,
          timestamp: record.occurredAt.toISOString(),
          properties: {
            ...record.props,
            distinct_id: actorId,
            $session_id: record.sessionId,
            $pathname: record.path,
            $device_type: record.device,
            $process_person_profile: false,
            $geoip_disable: true,
          },
        })),
      }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) logger.warn({ status: response.status }, "posthog rejected usage events");
  } catch (error) {
    logger.warn({ error: safeError(error) }, "posthog unreachable");
  }
}

// ─── Reading it back ────────────────────────────────────────────────────────

export type UsageSummary = {
  days: number;
  totalEvents: number;
  /** Recorded for the whole workspace, before tracking was per person. */
  olderWorkspaceEvents: number;
  topPages: { path: string; views: number }[];
  /** 75th percentile per metric, which is how Google grades these. */
  vitals: { metric: WebVitalName; p75: number; samples: number }[];
  assistant: { asked: number; up: number; down: number };
};

/** What has been recorded about one person. Nobody else sharing the workspace is in it. */
export async function getUsageSummary(
  userId: string,
  tenantId: string,
  days = 30
): Promise<UsageSummary> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const own = { actor: { userId } };
  const where = { ...own, occurredAt: { gte: since } };

  const [totalEvents, olderWorkspaceEvents, pages, vitals, asked, ratings] = await Promise.all([
    prisma.usageEvent.count({ where: own }),
    prisma.usageEvent.count({ where: { tenantId, actorId: null } }),
    prisma.usageEvent.groupBy({
      by: ["path"],
      where: { ...where, name: "page_view" },
      _count: { _all: true },
      orderBy: { _count: { path: "desc" } },
      take: 8,
    }),
    prisma.$queryRaw<{ metric: WebVitalName; p75: number; samples: bigint }[]>`
      SELECT props->>'metric' AS metric,
             percentile_cont(0.75) WITHIN GROUP (ORDER BY (props->>'value')::float) AS p75,
             count(*) AS samples
      FROM "UsageEvent"
      JOIN "TelemetryIdentity" USING ("actorId")
      WHERE "userId" = ${userId} AND "occurredAt" >= ${since} AND name = 'web_vital'
      GROUP BY 1`,
    prisma.usageEvent.count({ where: { ...where, name: "assistant_asked" } }),
    prisma.usageEvent.findMany({
      where: { ...where, name: "assistant_rated" },
      select: { props: true },
    }),
  ]);

  const rated = (value: string) =>
    ratings.filter((r) => (r.props as { rating?: string } | null)?.rating === value).length;

  return {
    days,
    totalEvents,
    olderWorkspaceEvents,
    topPages: pages.map((p) => ({ path: p.path ?? "/", views: p._count._all })),
    vitals: WEB_VITALS.flatMap((metric) => {
      const row = vitals.find((v) => v.metric === metric);
      return row ? [{ metric, p75: row.p75, samples: Number(row.samples) }] : [];
    }),
    assistant: { asked, up: rated("up"), down: rated("down") },
  };
}
