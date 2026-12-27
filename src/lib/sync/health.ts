import { SyncRunStatus } from "@prisma/client";

import { isPlaidRecurringEnabled } from "@/lib/env";
import { formatMonthDay } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { getEffectiveUsage } from "@/lib/valafi/governor";
import type { ValafiUsageSnapshot } from "@/lib/valafi/types";

/** Scheduled sync runs daily (vercel.json); allow a missed run's worth of slack. */
export const STALE_AFTER_MS = 36 * 60 * 60 * 1000;
export const HISTORY_DAYS = 14;
const RECENT_RUNS = 50;
const DAY_MS = 24 * 60 * 60 * 1000;

export type HealthLevel = "healthy" | "stale" | "degraded" | "error" | "disabled";

export type DayCell = {
  /** YYYY-MM-DD (UTC) */
  day: string;
  success: number;
  error: number;
  skipped: number;
};

export type RunStats = {
  total: number;
  success: number;
  error: number;
  skipped: number;
  /** success / (success + error); null when nothing has completed. */
  successRate: number | null;
  avgDurationMs: number | null;
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
};

export type ConnectionHealth = {
  id: string;
  provider: "plaid" | "snaptrade";
  name: string;
  status: string;
  level: HealthLevel;
  reason: string;
  lastSyncAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  accountCount: number;
  /** Banks only: when it stops working unless someone signs in again. */
  disconnectsAt: string | null;
  /** Banks only: it has accounts that aren't shared with the app yet. */
  hasNewAccounts: boolean;
  stats: RunStats;
  days: DayCell[];
  /** Plaid only: last Recurring Transactions fetch (cost-gated, daily). */
  lastRecurringFetchAt?: string | null;
};

export type HealthRun = {
  id: string;
  provider: "plaid" | "snaptrade";
  connection: string;
  source: string;
  status: string;
  startedAt: string;
  durationMs: number | null;
  summary: string;
  errorCode: string | null;
  errorMessage: string | null;
};

export type SyncHealth = {
  generatedAt: string;
  overall: HealthLevel;
  connections: ConnectionHealth[];
  runs: HealthRun[];
  quotas: {
    valafi: ValafiUsageSnapshot & { history: Array<{ date: string; requests: number }> };
    plaidRecurringEnabled: boolean;
  };
};

type RunLike = {
  status: SyncRunStatus;
  startedAt: Date;
  completedAt: Date | null;
};

export function summarizeRuns(runs: RunLike[]): RunStats {
  let success = 0;
  let error = 0;
  let skipped = 0;
  let durationTotal = 0;
  let durationCount = 0;
  let lastSuccessAt: Date | null = null;
  let lastErrorAt: Date | null = null;

  for (const r of runs) {
    if (r.status === SyncRunStatus.SUCCESS) {
      success += 1;
      if (!lastSuccessAt || r.startedAt > lastSuccessAt) lastSuccessAt = r.startedAt;
    } else if (r.status === SyncRunStatus.ERROR) {
      error += 1;
      if (!lastErrorAt || r.startedAt > lastErrorAt) lastErrorAt = r.startedAt;
    } else if (r.status === SyncRunStatus.SKIPPED) {
      skipped += 1;
    }
    if (r.completedAt && r.status !== SyncRunStatus.SKIPPED) {
      durationTotal += r.completedAt.getTime() - r.startedAt.getTime();
      durationCount += 1;
    }
  }

  const completed = success + error;
  return {
    total: runs.length,
    success,
    error,
    skipped,
    successRate: completed ? success / completed : null,
    avgDurationMs: durationCount ? Math.round(durationTotal / durationCount) : null,
    lastSuccessAt: lastSuccessAt?.toISOString() ?? null,
    lastErrorAt: lastErrorAt?.toISOString() ?? null,
  };
}

export function bucketRunsByDay(runs: RunLike[], now: Date, days = HISTORY_DAYS): DayCell[] {
  const cells: DayCell[] = [];
  const index = new Map<string, DayCell>();
  for (let i = days - 1; i >= 0; i -= 1) {
    const day = new Date(now.getTime() - i * DAY_MS).toISOString().slice(0, 10);
    const cell = { day, success: 0, error: 0, skipped: 0 };
    cells.push(cell);
    index.set(day, cell);
  }
  for (const r of runs) {
    const cell = index.get(r.startedAt.toISOString().slice(0, 10));
    if (!cell) continue;
    if (r.status === SyncRunStatus.SUCCESS) cell.success += 1;
    else if (r.status === SyncRunStatus.ERROR) cell.error += 1;
    else if (r.status === SyncRunStatus.SKIPPED) cell.skipped += 1;
  }
  return cells;
}

/**
 * Classify a connection. Order matters: having to sign in again, now or soon,
 * outranks staleness, which outranks a recent failed run that the
 * connection has since recovered from or not.
 */
export function classifyConnection(input: {
  status: string;
  disabled?: boolean;
  disconnectsAt?: Date | null;
  lastSyncAt: Date | null;
  stats: RunStats;
  now: Date;
}): { level: HealthLevel; reason: string } {
  if (input.disabled || input.status === "DISABLED") {
    return { level: "error", reason: "Signed out — reconnect to carry on, your history stays" };
  }
  if (input.status === "DISCONNECTED") {
    return { level: "error", reason: "Disconnected — link this bank again, your history stays" };
  }
  if (input.status === "ERROR") {
    return { level: "error", reason: "Needs attention — re-authenticate or retry" };
  }
  if (input.disconnectsAt) {
    const day = formatMonthDay(input.disconnectsAt);
    return { level: "error", reason: `Stops updating around ${day} unless you sign in again` };
  }
  if (!input.lastSyncAt) {
    return { level: "stale", reason: "Never synced" };
  }
  const age = input.now.getTime() - input.lastSyncAt.getTime();
  if (age > STALE_AFTER_MS) {
    return { level: "stale", reason: `No successful sync in ${Math.floor(age / DAY_MS) || 1}d` };
  }
  const { lastErrorAt, lastSuccessAt } = input.stats;
  if (lastErrorAt && (!lastSuccessAt || lastErrorAt > lastSuccessAt)) {
    return { level: "degraded", reason: "Most recent run failed" };
  }
  if (input.stats.successRate !== null && input.stats.successRate < 0.8) {
    return { level: "degraded", reason: "Frequent failures in the last 14 days" };
  }
  return { level: "healthy", reason: "Syncing normally" };
}

const LEVEL_RANK: Record<HealthLevel, number> = {
  disabled: 0,
  healthy: 1,
  stale: 2,
  degraded: 3,
  error: 4,
};

export function worstLevel(levels: HealthLevel[]): HealthLevel {
  return levels.reduce<HealthLevel>(
    (worst, l) => (LEVEL_RANK[l] > LEVEL_RANK[worst] ? l : worst),
    "healthy"
  );
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

export async function getSyncHealth(tenantId: string, now = new Date()): Promise<SyncHealth> {
  const since = new Date(now.getTime() - HISTORY_DAYS * DAY_MS);
  const usageSince = new Date(now.getTime() - (HISTORY_DAYS - 1) * DAY_MS)
    .toISOString()
    .slice(0, 10);

  const [
    items,
    connections,
    plaidRuns,
    snapRuns,
    recentPlaidRuns,
    recentSnapRuns,
    valafi,
    valafiHistory,
  ] = await Promise.all([
    prisma.plaidItem.findMany({
      where: { tenantId },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        institutionName: true,
        status: true,
        lastSyncAt: true,
        lastRecurringFetchAt: true,
        disconnectsAt: true,
        newAccountsAt: true,
        errorCode: true,
        errorMessage: true,
        _count: { select: { accounts: { where: { tracked: true } } } },
      },
    }),
    prisma.snapTradeConnection.findMany({
      where: { tenantId },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        brokerageName: true,
        name: true,
        status: true,
        disabled: true,
        lastSyncAt: true,
        errorCode: true,
        errorMessage: true,
        _count: { select: { accounts: true } },
      },
    }),
    prisma.syncRun.findMany({
      where: { tenantId, startedAt: { gte: since } },
      orderBy: { startedAt: "desc" },
      include: { item: { select: { institutionName: true } } },
    }),
    prisma.snapTradeSyncRun.findMany({
      where: { tenantId, startedAt: { gte: since } },
      orderBy: { startedAt: "desc" },
      include: { connection: { select: { brokerageName: true, name: true } } },
    }),
    // The run log isn't windowed: a connection that stopped syncing a month ago
    // should still show its last runs rather than an empty table.
    prisma.syncRun.findMany({
      where: { tenantId },
      orderBy: { startedAt: "desc" },
      take: RECENT_RUNS,
      include: { item: { select: { institutionName: true } } },
    }),
    prisma.snapTradeSyncRun.findMany({
      where: { tenantId },
      orderBy: { startedAt: "desc" },
      take: RECENT_RUNS,
      include: { connection: { select: { brokerageName: true, name: true } } },
    }),
    getEffectiveUsage(),
    prisma.valafiUsageDay.findMany({
      where: { date: { gte: usageSince } },
      orderBy: { date: "asc" },
    }),
  ]);

  const plaidHealth: ConnectionHealth[] = items.map((item) => {
    const runs = plaidRuns.filter((r) => r.itemId === item.id);
    const stats = summarizeRuns(runs);
    const { level, reason } = classifyConnection({
      status: item.status,
      disconnectsAt: item.disconnectsAt,
      lastSyncAt: item.lastSyncAt,
      stats,
      now,
    });
    return {
      id: item.id,
      provider: "plaid",
      name: item.institutionName ?? "Bank connection",
      status: item.status,
      level,
      reason,
      lastSyncAt: item.lastSyncAt?.toISOString() ?? null,
      errorCode: item.errorCode,
      errorMessage: item.errorMessage,
      accountCount: item._count.accounts,
      disconnectsAt: item.disconnectsAt?.toISOString() ?? null,
      hasNewAccounts: item.newAccountsAt != null,
      stats,
      days: bucketRunsByDay(runs, now),
      lastRecurringFetchAt: item.lastRecurringFetchAt?.toISOString() ?? null,
    };
  });

  const snapHealth: ConnectionHealth[] = connections.map((c) => {
    // A null connectionId is a tenant-wide run covering every connection.
    const runs = snapRuns.filter((r) => r.connectionId === c.id || r.connectionId === null);
    const stats = summarizeRuns(runs);
    const { level, reason } = classifyConnection({
      status: c.status,
      disabled: c.disabled,
      lastSyncAt: c.lastSyncAt,
      stats,
      now,
    });
    return {
      id: c.id,
      provider: "snaptrade",
      name: c.brokerageName ?? c.name ?? "Brokerage connection",
      status: c.disabled ? "DISABLED" : c.status,
      level,
      reason,
      lastSyncAt: c.lastSyncAt?.toISOString() ?? null,
      errorCode: c.errorCode,
      errorMessage: c.errorMessage,
      accountCount: c._count.accounts,
      disconnectsAt: null,
      hasNewAccounts: false,
      stats,
      days: bucketRunsByDay(runs, now),
    };
  });

  const runs: HealthRun[] = [
    ...recentPlaidRuns.map((r) => ({
      id: r.id,
      provider: "plaid" as const,
      connection: r.item?.institutionName ?? "—",
      source: r.source,
      status: r.status,
      startedAt: r.startedAt,
      completedAt: r.completedAt,
      summary: `+${r.addedCount} · ~${r.modifiedCount} · −${r.removedCount}`,
      errorCode: r.errorCode,
      errorMessage: r.errorMessage,
    })),
    ...recentSnapRuns.map((r) => ({
      id: r.id,
      provider: "snaptrade" as const,
      connection: r.connection?.brokerageName ?? r.connection?.name ?? "All brokerages",
      source: r.source,
      status: r.status,
      startedAt: r.startedAt,
      completedAt: r.completedAt,
      summary: `${plural(r.positionsCount, "position", "positions")} · ${plural(r.activitiesCount, "activity", "activities")}`,
      errorCode: r.errorCode,
      errorMessage: r.errorMessage,
    })),
  ]
    .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
    .slice(0, RECENT_RUNS)
    .map(({ startedAt, completedAt, ...rest }) => ({
      ...rest,
      startedAt: startedAt.toISOString(),
      durationMs: completedAt ? completedAt.getTime() - startedAt.getTime() : null,
    }));

  const all = [...plaidHealth, ...snapHealth];

  return {
    generatedAt: now.toISOString(),
    overall: all.length ? worstLevel(all.map((c) => c.level)) : "disabled",
    connections: all,
    runs,
    quotas: {
      valafi: {
        ...valafi,
        history: bucketRunsByDay([], now).map(({ day }) => {
          const row = valafiHistory.find((d) => d.date === day);
          return { date: day, requests: row ? Math.max(row.requests, row.remoteRequests ?? 0) : 0 };
        }),
      },
      plaidRecurringEnabled: isPlaidRecurringEnabled(),
    },
  };
}

/** Lightweight list of sync targets for the command palette's "Sync all". */
export async function getSyncTargets(tenantId: string) {
  const [items, snaptradeCount] = await Promise.all([
    prisma.plaidItem.findMany({
      where: { tenantId, status: { not: "DISCONNECTED" } },
      select: { id: true, status: true },
    }),
    prisma.snapTradeConnection.count({ where: { tenantId, disabled: false } }),
  ]);
  return { items, hasSnaptrade: snaptradeCount > 0 };
}

export type SyncTargets = Awaited<ReturnType<typeof getSyncTargets>>;
