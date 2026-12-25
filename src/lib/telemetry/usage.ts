import { createHash } from "node:crypto";

import { Prisma } from "@prisma/client";
import { z } from "zod";

import { logger, safeError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import {
  USAGE_RETENTION_DAYS,
  type UsageEventName,
  WEB_VITALS,
  type WebVitalName,
} from "@/lib/telemetry/events";
import { normalizePath } from "@/lib/telemetry/paths";

const mode = z.enum(["fact", "reasoning"]);
const model = z.enum(["local", "openai"]);
/** A short machine name such as "low_balance". Free text doesn't fit. */
const kind = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/);

const PROPS: Record<UsageEventName, z.ZodType> = {
  page_view: z.strictObject({}),
  web_vital: z.strictObject({ metric: z.enum(WEB_VITALS), value: z.number().min(0).max(600_000) }),
  palette_opened: z.strictObject({}),
  assistant_asked: z.strictObject({ mode, model }),
  assistant_rated: z.strictObject({ rating: z.enum(["up", "down"]), mode, model }),
  insight_opened: z.strictObject({ kind }),
  insight_dismissed: z.strictObject({ kind }),
  plan_changed: z.strictObject({ section: z.enum(["forecast", "debt", "future"]) }),
  export_downloaded: z.strictObject({ dataset: kind }),
};

export const usageBatchSchema = z.object({
  sessionId: z.uuid(),
  events: z
    .array(
      z
        .object({
          name: z.enum(Object.keys(PROPS) as [UsageEventName, ...UsageEventName[]]),
          path: z.string().max(200),
          props: z.unknown(),
        })
        .refine((event) => PROPS[event.name].safeParse(event.props).success, "Unexpected props")
    )
    .min(1)
    .max(50),
});

export type UsageBatch = z.infer<typeof usageBatchSchema>;

/**
 * The browser's id for a tab outlives "Delete", so on its own it could tie new events
 * to copies of old ones held elsewhere. Mixed with the person's id, which "Delete"
 * replaces, it can't.
 */
export function withPrivateSession(actorId: string, batch: UsageBatch): UsageBatch {
  const sessionId = createHash("sha256")
    .update(`${actorId}:${batch.sessionId}`)
    .digest("hex")
    .slice(0, 32);
  return { ...batch, sessionId };
}

/** Who a batch belongs to. `actorId` comes from `getActorId`, never from the browser. */
export type UsageOwner = { tenantId: string; actorId: string };

export async function recordUsage({ tenantId, actorId }: UsageOwner, batch: UsageBatch) {
  try {
    await prisma.usageEvent.createMany({
      data: batch.events.map((event) => ({
        tenantId,
        actorId,
        name: event.name,
        // The browser already normalizes, but the browser isn't trusted.
        path: normalizePath(event.path),
        props: event.props as Prisma.InputJsonValue,
        sessionId: batch.sessionId,
      })),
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
  const { count } = await prisma.usageEvent.deleteMany({ where: { createdAt: { lt: cutoff } } });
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
export async function forwardToPostHog(actorId: string, batch: UsageBatch) {
  const apiKey = process.env.POSTHOG_KEY;
  if (!apiKey) return;

  const host = (process.env.POSTHOG_HOST || "https://us.i.posthog.com").replace(/\/$/, "");
  const timestamp = new Date().toISOString();

  try {
    const response = await fetch(`${host}/batch/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: apiKey,
        batch: batch.events.map((event) => ({
          event: event.name === "page_view" ? "$pageview" : event.name,
          timestamp,
          properties: {
            ...(event.props as object),
            distinct_id: actorId,
            $session_id: batch.sessionId,
            $pathname: normalizePath(event.path),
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
  const where = { ...own, createdAt: { gte: since } };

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
      WHERE "userId" = ${userId} AND "UsageEvent"."createdAt" >= ${since} AND name = 'web_vital'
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
