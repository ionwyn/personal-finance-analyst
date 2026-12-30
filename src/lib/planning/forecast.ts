import { addUtcDays, fromISODate, type ISODate, toISODate } from "@/lib/calendar/dates";

// ─── Cash-flow forecast ─────────────────────────────────────────────────────
// Pure and dependency-free, so the page can re-run it in the browser on every
// keystroke of a what-if.
//
// The model: start from chequing today; add paycheques and subtract bills on the
// days they land; subtract everyday spending evenly. Card purchases count on the
// day they're made, not when the card is paid. That runs slightly early, which is
// the safe direction for a low-balance warning.

export type ForecastEventKind = "income" | "bill" | "savings" | "card" | "whatif";

export type ForecastEvent = {
  date: ISODate;
  label: string;
  /** Signed from the account's point of view: money in is positive. */
  amount: number;
  kind: ForecastEventKind;
  /** Already paid, but the bank hasn't taken it from the balance yet. */
  pending?: boolean;
  /** Why it's on this day, if that isn't the day it's due. */
  note?: string;
};

export const eventName = ({ label, pending, note }: ForecastEvent) => {
  const why = pending ? "payment pending" : note;
  return why ? `${label} (${why})` : label;
};

export type EverydaySpending = {
  /** Average per day over the sample. */
  perDay: number;
  /** How much a typical week strays from the average. */
  weeklyDeviation: number;
};

export type ForecastPoint = {
  date: ISODate;
  balance: number;
  /** Roughly two times in three the real balance should land between these. */
  low: number;
  high: number;
  events: ForecastEvent[];
};

export type Forecast = {
  points: ForecastPoint[];
  lowest: { date: ISODate; balance: number };
  endBalance: number;
  firstBelowAlert: ISODate | null;
  firstBelowZero: ISODate | null;
  totals: { income: number; bills: number; everyday: number };
};

export function forecastCash(input: {
  today: ISODate;
  days: number;
  startBalance: number;
  events: ForecastEvent[];
  everyday: EverydaySpending;
  lowBalanceAlert: number;
}): Forecast {
  const start = fromISODate(input.today);
  const byDate = new Map<ISODate, ForecastEvent[]>();
  for (const event of input.events) {
    byDate.set(event.date, [...(byDate.get(event.date) ?? []), event]);
  }

  const points: ForecastPoint[] = [];
  const totals = { income: 0, bills: 0, everyday: 0 };
  let balance = input.startBalance;

  for (let day = 0; day <= input.days; day += 1) {
    const date = toISODate(addUtcDays(start, day));
    const events = byDate.get(date) ?? [];
    for (const event of events) {
      balance += event.amount;
      if (event.amount >= 0) totals.income += event.amount;
      else totals.bills -= event.amount;
    }
    // Today's balance already reflects today's purchases.
    if (day > 0) {
      balance -= input.everyday.perDay;
      totals.everyday += input.everyday.perDay;
    }
    // Weeks vary independently, so uncertainty grows with the square root of time.
    const spread = input.everyday.weeklyDeviation * Math.sqrt(day / 7);
    points.push({ date, balance, low: balance - spread, high: balance + spread, events });
  }

  const lowest = points.reduce((min, point) => (point.balance < min.balance ? point : min));
  return {
    points,
    lowest: { date: lowest.date, balance: lowest.balance },
    endBalance: points[points.length - 1].balance,
    firstBelowAlert: points.find((p) => p.balance < input.lowBalanceAlert)?.date ?? null,
    firstBelowZero: points.find((p) => p.balance < 0)?.date ?? null,
    totals,
  };
}

/**
 * Everyday spending from recent history. `dailyTotals` maps a day to what was
 * spent on it, with bills already taken out.
 */
export function measureEverydaySpending(
  dailyTotals: Map<ISODate, number>,
  today: ISODate,
  weeks = 13
): EverydaySpending & { weeksMeasured: number } {
  const end = fromISODate(today);
  const weekly: number[] = [];
  for (let week = 0; week < weeks; week += 1) {
    let total = 0;
    for (let day = 1; day <= 7; day += 1) {
      total += dailyTotals.get(toISODate(addUtcDays(end, -(week * 7 + day)))) ?? 0;
    }
    weekly.push(total);
  }
  // A newly linked account has empty weeks before its history starts. Those are
  // unknown, not frugal, so they don't count.
  while (weekly.length > 0 && weekly[weekly.length - 1] === 0) weekly.pop();
  if (weekly.length === 0) return { perDay: 0, weeklyDeviation: 0, weeksMeasured: 0 };

  const mean = weekly.reduce((sum, value) => sum + value, 0) / weekly.length;
  const variance =
    weekly.length < 2
      ? 0
      : weekly.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (weekly.length - 1);
  return {
    perDay: Math.max(0, mean / 7),
    weeklyDeviation: Math.sqrt(variance),
    weeksMeasured: weekly.length,
  };
}

export type WhatIfVerdict = {
  tone: "good" | "caution" | "bad";
  headline: string;
  lowest: { date: ISODate; balance: number };
};

/** Compare a forecast that includes a purchase against the user's own cushion. */
export function judgeWhatIf(withPurchase: Forecast, lowBalanceAlert: number): WhatIfVerdict {
  const { lowest } = withPurchase;
  if (lowest.balance < 0) {
    return { tone: "bad", headline: "This would overdraw your chequing", lowest };
  }
  if (lowest.balance < lowBalanceAlert) {
    return { tone: "caution", headline: "It fits, but dips into your cushion", lowest };
  }
  return { tone: "good", headline: "It fits", lowest };
}
