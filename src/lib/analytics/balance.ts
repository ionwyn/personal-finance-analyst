import type { Prisma } from "@prisma/client";

import { formatUtcDay, isoDayInAppZone } from "@/lib/app-day";
import { delta, isLiabilityType, numberValue } from "@/lib/analytics/dashboard-helpers";
import type { BalancePoint } from "@/lib/analytics/types";
import { addUtcDays, fromISODate, toISODate } from "@/lib/calendar/dates";

export type BalanceSnapshotInput = {
  accountId: string;
  capturedAt: Date;
  currentBalance: Prisma.Decimal | number | null;
};

/** Daily portfolio value, or null when no trustworthy history exists. */
export type InvestmentHistory = {
  inceptionDate: string | null;
  points: { date: string; value: number }[];
} | null;

type DatedBalance = BalancePoint & { iso: string };

/**
 * Net worth per day across bank accounts and investments.
 *
 * - One balance per account per day: refreshing twice in a day must not count
 *   the account twice, so the last snapshot wins.
 * - Balances carry forward: if one bank fails to sync for a day, its money has
 *   not vanished.
 * - An account's first known balance also applies to earlier days, so linking an
 *   account doesn't look like a windfall.
 * - Investments use their value on that day. Without a reconciled history they
 *   are held flat at today's value, and `investmentsHeldFlat` says so.
 */
export function buildNetWorthHistory(input: {
  snapshots: BalanceSnapshotInput[];
  accountTypes: Map<string, string>;
  investments: InvestmentHistory;
  currentInvestmentValue: number;
  today: Date;
}): { history: DatedBalance[]; investmentsHeldFlat: boolean } {
  const byDay = new Map<string, Map<string, number>>();
  const known = new Map<string, number>();

  const ordered = [...input.snapshots].sort(
    (a, b) => a.capturedAt.getTime() - b.capturedAt.getTime()
  );
  for (const snapshot of ordered) {
    const type = input.accountTypes.get(snapshot.accountId);
    if (type === undefined || snapshot.currentBalance == null) continue;
    const value = numberValue(snapshot.currentBalance);
    const signed = isLiabilityType(type) ? -Math.abs(value) : value;
    const day = isoDayInAppZone(snapshot.capturedAt);
    const accounts = byDay.get(day) ?? new Map<string, number>();
    accounts.set(snapshot.accountId, signed);
    byDay.set(day, accounts);
    if (!known.has(snapshot.accountId)) known.set(snapshot.accountId, signed);
  }

  const todayIso = toISODate(input.today);
  const investmentOn = investmentLookup(input.investments, input.currentInvestmentValue, todayIso);

  const history = [...byDay.keys()].sort().map((iso) => {
    for (const [accountId, balance] of byDay.get(iso)!) known.set(accountId, balance);
    const cash = [...known.values()].reduce((sum, balance) => sum + balance, 0);
    return {
      iso,
      date: formatUtcDay(fromISODate(iso), { month: "short", day: "numeric" }),
      balance: cash + investmentOn(iso),
    };
  });

  return {
    history,
    investmentsHeldFlat: input.currentInvestmentValue !== 0 && !input.investments?.points.length,
  };
}

/** Requires ascending day lookups, which is how the history is built. */
function investmentLookup(history: InvestmentHistory, current: number, todayIso: string) {
  if (!history?.points.length) return () => current;
  const points = [...history.points].sort((a, b) => a.date.localeCompare(b.date));
  let index = -1;

  return (iso: string) => {
    if (iso >= todayIso) return current;
    if (history.inceptionDate && iso < history.inceptionDate) return 0;
    while (index + 1 < points.length && points[index + 1].date <= iso) index += 1;
    return points[Math.max(index, 0)].value;
  };
}

export function buildBalanceSpark(history: BalancePoint[]): number[] {
  if (history.length <= 32) return history.map((p) => p.balance);
  const stride = Math.ceil(history.length / 32);
  return history
    .filter((_, i) => i % stride === 0 || i === history.length - 1)
    .map((p) => p.balance);
}

/** Percent change against the most recent balance at least 30 days old. */
export function computeBalanceDelta(history: DatedBalance[], today: Date): number | null {
  if (history.length < 2) return null;
  const cutoff = toISODate(addUtcDays(today, -30));
  const prior = history.filter((point) => point.iso <= cutoff).at(-1);
  if (!prior) return null;
  return delta(history[history.length - 1].balance, prior.balance);
}
