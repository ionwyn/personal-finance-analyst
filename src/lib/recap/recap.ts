import { addUtcDays, fromISODate, type ISODate, toISODate } from "@/lib/calendar/dates";
import { normalizeMerchant } from "@/lib/cycles/utils";

// ─── Monthly recap ──────────────────────────────────────────────────────────

export type RecapTxn = {
  date: ISODate;
  /** Positive = spent. Refunds are negative. */
  amount: number;
  merchant: string;
  category: string;
  /** A confirmed regular bill. It isn't a choice made that day. */
  isBill: boolean;
};

export type RecapDay = {
  date: ISODate;
  /** Everything but regular bills. */
  spent: number;
  bills: number;
  /** 0 = nothing, 4 = among the month's biggest days. */
  level: 0 | 1 | 2 | 3 | 4;
  isToday: boolean;
  isFuture: boolean;
};

export type Recap = {
  days: RecapDay[];
  spent: number;
  income: number;
  /** Average over the months before, up to the same day when the month isn't over. */
  usualSpent: number | null;
  noSpendDays: number;
  longestStreak: number;
  /** No-spend days in a row up to today; null for a finished month. */
  currentStreak: number | null;
  bestNoSpend: { month: string; days: number } | null;
  biggestDay: { date: ISODate; spent: number } | null;
  biggestPurchase: RecapTxn | null;
  favourites: { merchant: string; visits: number; spent: number }[];
  movers: { category: string; now: number; usual: number }[];
  isComplete: boolean;
};

export function monthDays(month: string): ISODate[] {
  const start = fromISODate(`${month}-01`);
  const days: ISODate[] = [];
  for (let day = start; toISODate(day).startsWith(month); day = addUtcDays(day, 1)) {
    days.push(toISODate(day));
  }
  return days;
}

export function shiftMonth(month: string, by: number): string {
  const [year, index] = month.split("-").map(Number);
  return toISODate(new Date(Date.UTC(year, index - 1 + by, 1))).slice(0, 7);
}

function dailySpend(spending: RecapTxn[]): Map<ISODate, number> {
  const totals = new Map<ISODate, number>();
  for (const txn of spending) {
    // A refund doesn't un-spend the day it lands on.
    if (txn.isBill || txn.amount <= 0) continue;
    totals.set(txn.date, (totals.get(txn.date) ?? 0) + txn.amount);
  }
  return totals;
}

export function buildRecap(input: {
  month: string;
  today: ISODate;
  /** This month and the three before it. */
  spending: RecapTxn[];
  incomeThisMonth: number;
  firstDate: ISODate | null;
}): Recap {
  const { month, today, spending } = input;
  const isComplete = today.slice(0, 7) > month;
  const dayLimit = isComplete ? 31 : Number(today.slice(8, 10));
  const inMonth = spending.filter((t) => t.date.startsWith(month) && t.date <= today);

  // A month only partly on record would drag the comparison down.
  const earlier = [1, 2, 3]
    .map((back) => shiftMonth(month, -back))
    .filter((key) => input.firstDate !== null && input.firstDate <= `${key}-01`);
  const comparable = spending.filter(
    (t) => earlier.includes(t.date.slice(0, 7)) && Number(t.date.slice(8, 10)) <= dayLimit
  );
  const total = (rows: RecapTxn[]) => rows.reduce((sum, t) => sum + t.amount, 0);

  // ─── Days ───
  const spendByDay = dailySpend(spending);
  const billsByDay = new Map<ISODate, number>();
  for (const txn of inMonth) {
    if (txn.isBill) billsByDay.set(txn.date, (billsByDay.get(txn.date) ?? 0) + txn.amount);
  }
  const active = monthDays(month)
    .map((date) => spendByDay.get(date) ?? 0)
    .filter((spent) => spent > 0)
    .sort((a, b) => a - b);
  const level = (spent: number): RecapDay["level"] => {
    if (spent <= 0) return 0;
    const rank = active.filter((value) => value <= spent).length / active.length;
    return Math.max(1, Math.ceil(rank * 4)) as RecapDay["level"];
  };
  const days: RecapDay[] = monthDays(month).map((date) => {
    const isFuture = date > today;
    const spent = isFuture ? 0 : (spendByDay.get(date) ?? 0);
    return {
      date,
      spent,
      bills: billsByDay.get(date) ?? 0,
      level: level(spent),
      isToday: date === today,
      isFuture,
    };
  });

  // Today isn't over, so it only counts once something has been spent.
  const settled = days.filter((day) => !day.isFuture && (day.date !== today || day.spent > 0));
  let run = 0;
  let longestStreak = 0;
  for (const day of settled) {
    run = day.spent === 0 ? run + 1 : 0;
    longestStreak = Math.max(longestStreak, run);
  }
  const quietDays = (key: string) =>
    monthDays(key).filter((date) => date < today && !spendByDay.has(date)).length;
  const bestNoSpend = earlier
    .map((key) => ({ month: key, days: quietDays(key) }))
    .reduce<Recap["bestNoSpend"]>((best, m) => (!best || m.days > best.days ? m : best), null);

  // ─── Places and purchases ───
  const purchases = inMonth.filter((t) => !t.isBill && t.amount > 0);
  const places = new Map<string, { merchant: string; visits: number; spent: number }>();
  for (const txn of purchases) {
    const key = normalizeMerchant(txn.merchant);
    const place = places.get(key) ?? { merchant: txn.merchant, visits: 0, spent: 0 };
    place.visits += 1;
    place.spent += txn.amount;
    places.set(key, place);
  }

  // ─── What moved ───
  const byCategory = new Map<string, { now: number; usual: number }>();
  for (const [rows, field, divisor] of [
    [inMonth, "now", 1],
    [comparable, "usual", Math.max(1, earlier.length)],
  ] as const) {
    for (const txn of rows) {
      const entry = byCategory.get(txn.category) ?? { now: 0, usual: 0 };
      entry[field] += txn.amount / divisor;
      byCategory.set(txn.category, entry);
    }
  }

  const biggestDay = days.reduce<RecapDay | null>(
    (max, day) => (day.spent > (max?.spent ?? 0) ? day : max),
    null
  );

  return {
    days,
    spent: Math.max(0, total(inMonth)),
    income: input.incomeThisMonth,
    usualSpent: earlier.length ? Math.max(0, total(comparable)) / earlier.length : null,
    noSpendDays: settled.filter((day) => day.spent === 0).length,
    longestStreak,
    currentStreak: isComplete ? null : run,
    bestNoSpend,
    biggestDay: biggestDay ? { date: biggestDay.date, spent: biggestDay.spent } : null,
    biggestPurchase: purchases.reduce<RecapTxn | null>(
      (max, t) => (t.amount > (max?.amount ?? 0) ? t : max),
      null
    ),
    favourites: [...places.values()]
      .sort((a, b) => b.visits - a.visits || b.spent - a.spent)
      .slice(0, 5),
    movers: earlier.length
      ? [...byCategory]
          .map(([category, t]) => ({ category, ...t }))
          .filter((m) => Math.abs(m.now - m.usual) >= 20)
          .sort((a, b) => Math.abs(b.now - b.usual) - Math.abs(a.now - a.usual))
          .slice(0, 6)
      : [],
    isComplete,
  };
}
