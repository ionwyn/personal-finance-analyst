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

export async function isUsageAnalyticsEnabled(tenantId: string): Promise<boolean> {
  const settings = await prisma.userSettings.findUnique({
    where: { tenantId },
    select: { usageAnalytics: true },
  });
  return settings?.usageAnalytics ?? true;
}

export async function recordUsage(tenantId: string, batch: UsageBatch) {
  await prisma.usageEvent.createMany({
    data: batch.events.map((event) => ({
      tenantId,
      name: event.name,
      // The browser already normalizes, but the browser isn't trusted.
      path: normalizePath(event.path),
      props: event.props as Prisma.InputJsonValue,
      sessionId: batch.sessionId,
    })),
  });
}

/** Deletes usage events past their retention period. Called by the daily cron. */
export async function pruneUsage(now: Date = new Date()) {
  const cutoff = new Date(now.getTime() - USAGE_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const { count } = await prisma.usageEvent.deleteMany({ where: { createdAt: { lt: cutoff } } });
  return count;
}

// ─── Optional PostHog copy ──────────────────────────────────────────────────

export function isPostHogConfigured() {
  return Boolean(process.env.POSTHOG_KEY);
}

/**
 * Sends the same allowlisted events to PostHog when a key is set. This happens
 * on the server, so PostHog never sees the visitor's IP address or browser, and
 * the workspace appears only as a salted hash.
 */
export async function forwardToPostHog(tenantId: string, batch: UsageBatch) {
  const apiKey = process.env.POSTHOG_KEY;
  if (!apiKey) return;

  const distinctId = createHash("sha256")
    .update(`${process.env.NEXTAUTH_SECRET ?? ""}:${tenantId}`)
    .digest("hex")
    .slice(0, 32);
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
            distinct_id: distinctId,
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
  topPages: { path: string; views: number }[];
  /** 75th percentile per metric, which is how Google grades these. */
  vitals: { metric: WebVitalName; p75: number; samples: number }[];
  assistant: { asked: number; up: number; down: number };
};

export async function getUsageSummary(tenantId: string, days = 30): Promise<UsageSummary> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const where = { tenantId, createdAt: { gte: since } };

  const [totalEvents, pages, vitals, asked, ratings] = await Promise.all([
    prisma.usageEvent.count({ where }),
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
      WHERE "tenantId" = ${tenantId} AND "createdAt" >= ${since} AND name = 'web_vital'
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
    topPages: pages.map((p) => ({ path: p.path ?? "/", views: p._count._all })),
    vitals: WEB_VITALS.flatMap((metric) => {
      const row = vitals.find((v) => v.metric === metric);
      return row ? [{ metric, p75: row.p75, samples: Number(row.samples) }] : [];
    }),
    assistant: { asked, up: rated("up"), down: rated("down") },
  };
}
