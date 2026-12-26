import type { DecisionNote, HabitEventKind } from "@prisma/client";

import { appToday, isoDayInAppZone } from "@/lib/app-day";
import { toISODate } from "@/lib/calendar/dates";
import {
  calibration,
  type Calibration,
  type CheckHabit,
  checksPerDay,
  compareChecks,
  type Period,
  researchBeforeBuying,
  type ResearchHabit,
  watchlistToPurchase,
  type WatchHabit,
} from "@/lib/habits/habits";
import { habitSymbol } from "@/lib/habits/paths";
import { prisma } from "@/lib/prisma";

// ─── Someone's habits, for them alone ───────────────────────────────────────
// Everything here is found by `userId`, never by workspace, so a partner who shares the
// workspace can't see it, and neither can the owner. Nothing here is sent anywhere.

export const MAX_NOTES = 500;

export async function areHabitsOn(userId: string): Promise<boolean> {
  const tracking = await prisma.habitTracking.findUnique({ where: { userId } });
  return tracking?.since != null;
}

export async function setHabits(userId: string, on: boolean, now = new Date()) {
  await prisma.$transaction(async (tx) => {
    await tx.habitTracking.createMany({ data: { userId }, skipDuplicates: true });
    // Two clicks at once would otherwise both close the same period.
    const [{ since }] = await tx.$queryRaw<{ since: Date | null }[]>`
      SELECT "since" FROM "HabitTracking" WHERE "userId" = ${userId} FOR UPDATE`;
    if (on === (since !== null)) return;
    if (since) {
      await tx.habitPeriod.create({ data: { userId, startedAt: since, endedAt: now } });
    }
    await tx.habitTracking.update({ where: { userId }, data: { since: on ? now : null } });
  });
}

type HabitRecord = { kind: HabitEventKind; symbol?: string; seconds?: number };

/** Saves it only if they turned this on. Says whether they did. */
export async function recordHabit(userId: string, { symbol, ...event }: HabitRecord) {
  if (!(await areHabitsOn(userId))) return false;
  await prisma.habitEvent.create({
    data: { userId, ...event, symbol: symbol && habitSymbol(symbol) },
  });
  return true;
}

/** Deletes all of it. Recording stays on if it was, and starts from nothing. */
export async function deleteHabits(userId: string, now = new Date()) {
  await prisma.$transaction([
    prisma.habitEvent.deleteMany({ where: { userId } }),
    prisma.habitPeriod.deleteMany({ where: { userId } }),
    prisma.decisionNote.deleteMany({ where: { userId } }),
    prisma.habitTracking.updateMany({
      where: { userId, since: { not: null } },
      data: { since: now },
    }),
  ]);
}

export async function exportHabits(userId: string) {
  const [tracking, earlier, events, decisions] = await Promise.all([
    prisma.habitTracking.findUnique({ where: { userId } }),
    prisma.habitPeriod.findMany({
      where: { userId },
      select: { startedAt: true, endedAt: true },
      orderBy: { startedAt: "asc" },
    }),
    prisma.habitEvent.findMany({
      where: { userId },
      select: { kind: true, symbol: true, seconds: true, occurredAt: true },
      orderBy: { occurredAt: "asc" },
    }),
    prisma.decisionNote.findMany({
      where: { userId },
      omit: { userId: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  return {
    format: "habits-export",
    version: 1,
    exportedAt: new Date(),
    onSince: tracking?.since ?? null,
    earlier,
    events,
    decisions,
  };
}

// ─── The page ───────────────────────────────────────────────────────────────

export type Note = Pick<
  DecisionNote,
  "id" | "action" | "symbol" | "reason" | "sureness" | "verdict" | "lesson"
> & {
  /** Days, on the person's own calendar. */
  writtenOn: string;
  reviewOn: string;
  isDue: boolean;
};

export type Habits = {
  on: boolean;
  /** Anything to download or delete. */
  hasRecords: boolean;
  since: string | null;
  checks: CheckHabit;
  hasPortfolioHistory: boolean;
  research: ResearchHabit;
  watching: WatchHabit;
  notes: Note[];
  calibration: Calibration;
};

/** Call inside `inVisitorZone()`: habits go by the person's own days. */
export async function getHabits(userId: string, tenantId: string): Promise<Habits> {
  const [tracking, earlier, events, notes, points, trades] = await Promise.all([
    prisma.habitTracking.findUnique({ where: { userId } }),
    prisma.habitPeriod.findMany({ where: { userId } }),
    prisma.habitEvent.findMany({ where: { userId }, orderBy: { occurredAt: "asc" } }),
    prisma.decisionNote.findMany({ where: { userId }, orderBy: { createdAt: "desc" } }),
    prisma.portfolioPerformancePoint.findMany({
      where: { tenantId },
      select: { date: true, portfolio: true },
      orderBy: { date: "asc" },
    }),
    prisma.brokerLedgerEntry.findMany({
      where: {
        tenantId,
        activityType: "Trade",
        activitySubType: "BUY",
        symbolNorm: { not: null },
      },
      select: { symbolNorm: true, tradeDate: true },
    }),
  ]);

  const dayOf = (time: Date) => isoDayInAppZone(time);
  const today = toISODate(appToday());
  const periods: Period[] = [
    ...earlier.map(({ startedAt, endedAt }) => ({ from: dayOf(startedAt), to: dayOf(endedAt) })),
    ...(tracking?.since ? [{ from: dayOf(tracking.since), to: null }] : []),
  ];
  const buys = trades.map(({ symbolNorm, tradeDate }) => ({
    symbol: habitSymbol(symbolNorm!),
    day: toISODate(tradeDate),
  }));
  const ofKind = (...kinds: HabitEventKind[]) => events.filter(({ kind }) => kinds.includes(kind));

  return {
    on: tracking?.since != null,
    hasRecords: events.length > 0 || notes.length > 0,
    since: tracking?.since ? dayOf(tracking.since) : null,
    checks: compareChecks(
      checksPerDay(
        ofKind("PORTFOLIO_CHECK").map(({ occurredAt }) => occurredAt),
        dayOf
      ),
      points
        .map(({ date, portfolio }) => ({ day: toISODate(date), index: portfolio.toNumber() }))
        // Today isn't over yet.
        .filter(({ day }) => day < today),
      periods
    ),
    hasPortfolioHistory: points.length > 0,
    research: researchBeforeBuying(
      buys,
      ofKind("RESEARCH").map(({ symbol, seconds, occurredAt }) => ({
        symbol: symbol!,
        seconds: seconds ?? 0,
        day: dayOf(occurredAt),
      })),
      periods
    ),
    watching: watchlistToPurchase(
      ofKind("WATCH_ADDED", "WATCH_REMOVED").map(({ kind, symbol, occurredAt }) => ({
        symbol: symbol!,
        day: dayOf(occurredAt),
        added: kind === "WATCH_ADDED",
      })),
      buys,
      today
    ),
    notes: notes.map((note) => ({
      id: note.id,
      action: note.action,
      symbol: note.symbol,
      reason: note.reason,
      sureness: note.sureness,
      verdict: note.verdict,
      lesson: note.lesson,
      writtenOn: dayOf(note.createdAt),
      reviewOn: toISODate(note.reviewOn),
      isDue: note.verdict === null && toISODate(note.reviewOn) <= today,
    })),
    calibration: calibration(notes),
  };
}
