import { Prisma } from "@prisma/client";

import { cycleContaining, paydaysBetween, type PayRule } from "@/lib/cycles/pay-rule";
import type { Frequency } from "@/lib/cycles/types";

const DAY_MS = 24 * 60 * 60 * 1000;

// ─── UTC date helpers (mirror generate.ts / getCurrentCycle.ts conventions) ──

export function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

function diffDays(a: Date, b: Date): number {
  return Math.round((startOfUtcDay(a).getTime() - startOfUtcDay(b).getTime()) / DAY_MS);
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

function utcDay(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month, Math.min(day, lastDayOfMonth(year, month))));
}

// ─── Occurrence projection ───────────────────────────────────────────────────

export type ReservationExpense = {
  amount: Prisma.Decimal | number;
  frequency: string;
  nextDueDate: Date | null;
  accrualPerCycle: Prisma.Decimal | number;
  createdAt?: Date;
};

function stepDaysFor(frequency: Frequency): number | null {
  if (frequency === "weekly") return 7;
  if (frequency === "biweekly") return 14;
  return null; // monthly / annual step by calendar month/year
}

/**
 * The occurrence on or after `date` (UTC-day granularity). Patterns extend
 * infinitely in both directions from `nextDueDate`, so this always resolves.
 */
export function nextOccurrenceOnOrAfter(nextDueDate: Date, frequency: Frequency, date: Date): Date {
  const anchor = startOfUtcDay(nextDueDate);
  const target = startOfUtcDay(date);
  const step = stepDaysFor(frequency);
  if (step !== null) {
    const k = Math.ceil(diffDays(target, anchor) / step);
    return addDays(anchor, k * step);
  }
  const day = anchor.getUTCDate();
  if (frequency === "monthly") {
    let y = target.getUTCFullYear();
    let m = target.getUTCMonth();
    let cand = utcDay(y, m, day);
    if (cand < target) {
      m += 1;
      if (m > 11) {
        m = 0;
        y += 1;
      }
      cand = utcDay(y, m, day);
    }
    return cand;
  }
  // annual: fixed month-of-year + day
  const month = anchor.getUTCMonth();
  const y = target.getUTCFullYear();
  let cand = utcDay(y, month, day);
  if (cand < target) cand = utcDay(y + 1, month, day);
  return cand;
}

/** The occurrence strictly before `date`. */
export function previousOccurrenceBefore(
  nextDueDate: Date,
  frequency: Frequency,
  date: Date
): Date {
  const anchor = startOfUtcDay(nextDueDate);
  const target = startOfUtcDay(date);
  const step = stepDaysFor(frequency);
  if (step !== null) {
    const k = Math.ceil(diffDays(target, anchor) / step) - 1;
    return addDays(anchor, k * step);
  }
  const day = anchor.getUTCDate();
  if (frequency === "monthly") {
    let y = target.getUTCFullYear();
    let m = target.getUTCMonth();
    let cand = utcDay(y, m, day);
    if (cand >= target) {
      m -= 1;
      if (m < 0) {
        m = 11;
        y -= 1;
      }
      cand = utcDay(y, m, day);
    }
    return cand;
  }
  const month = anchor.getUTCMonth();
  const y = target.getUTCFullYear();
  let cand = utcDay(y, month, day);
  if (cand >= target) cand = utcDay(y - 1, month, day);
  return cand;
}

/** All occurrences within [from, to] inclusive (UTC-day granularity). */
export function occurrencesInRange(
  expense: Pick<ReservationExpense, "nextDueDate" | "frequency">,
  from: Date,
  to: Date
): Date[] {
  if (!expense.nextDueDate) return [];
  const freq = expense.frequency as Frequency;
  const toDay = startOfUtcDay(to);
  const out: Date[] = [];
  let cursor = nextOccurrenceOnOrAfter(expense.nextDueDate, freq, from);
  // Guard against an unbounded loop on bad input.
  for (let i = 0; i < 1000 && cursor <= toDay; i += 1) {
    out.push(cursor);
    cursor = nextOccurrenceOnOrAfter(expense.nextDueDate, freq, addDays(cursor, 1));
  }
  return out;
}

// ─── Which due dates are paid ────────────────────────────────────────────────

/** A payment this close to a due date was for that one, even if it came early or late. */
const EARLY_OR_LATE_DAYS = 14;

/** The due date a payment on `day` was for, or null when none is close enough. */
export function nearestDueDate(
  bill: Pick<ReservationExpense, "nextDueDate" | "frequency">,
  day: Date
): Date | null {
  const distance = (due: Date) => Math.abs(due.getTime() - day.getTime());
  const [nearest] = occurrencesInRange(
    bill,
    addDays(day, -EARLY_OR_LATE_DAYS),
    addDays(day, EARLY_OR_LATE_DAYS)
  ).sort((a, b) => distance(a) - distance(b));
  return nearest ?? null;
}

/**
 * Pairs a cycle's payments with the due dates they were for. As `stillNeeded` does, they count
 * for the cycle's own due dates, first ones first. A bill that isn't due in the cycle was paid
 * early or late, so there each payment is for the due date nearest to it.
 */
export function matchPayments<P extends { date: Date }>(
  bill: Pick<ReservationExpense, "nextDueDate" | "frequency">,
  cycle: { startDate: Date; endDate: Date },
  payments: P[]
): { due: Date; payment: P }[] {
  const dueDates = occurrencesInRange(bill, cycle.startDate, cycle.endDate);
  if (dueDates.length > 0) {
    return payments.slice(0, dueDates.length).map((payment, i) => ({ due: dueDates[i], payment }));
  }
  return payments.flatMap((payment) => {
    const due = nearestDueDate(bill, payment.date);
    return due ? [{ due, payment }] : [];
  });
}

// ─── Setting money aside ──────────────────────────────────────────────

export type CycleReservation = {
  /** What to set aside in this cycle: a growing share, or all of it once it's due. */
  reserved: Prisma.Decimal;
  /** The days it's due in this cycle. */
  dueDates: Date[];
  /** The first of those, or the next one after this cycle. Null without a due date. */
  dueDate: Date | null;
  /** How many cycles share the cost, and which of them this is, from 1. */
  spanCycles: number;
  position: number;
};

function toDecimal(value: Prisma.Decimal | number): Prisma.Decimal {
  return typeof value === "number" ? new Prisma.Decimal(value) : value;
}

/**
 * What to set aside for one bill in one cycle. If it's due in the cycle, the full amount
 * for each time. If it's due later, an equal share for every cycle since it was last due.
 * Without a due date, the average per cycle.
 */
export function computeCycleReservation(
  expense: ReservationExpense,
  cycle: { startDate: Date; endDate: Date },
  rule: PayRule
): CycleReservation {
  const amount = toDecimal(expense.amount);
  const cycleStart = startOfUtcDay(cycle.startDate);

  if (!expense.nextDueDate) {
    return {
      reserved: toDecimal(expense.accrualPerCycle),
      dueDates: [],
      dueDate: null,
      spanCycles: 1,
      position: 1,
    };
  }

  const dueDates = occurrencesInRange(expense, cycleStart, cycle.endDate);
  if (dueDates.length > 0) {
    return {
      reserved: amount.mul(dueDates.length),
      dueDates,
      dueDate: dueDates[0],
      spanCycles: 1,
      position: 1,
    };
  }

  const frequency = expense.frequency as Frequency;
  const nextDue = nextOccurrenceOnOrAfter(expense.nextDueDate, frequency, cycleStart);
  const lastDue = previousOccurrenceBefore(expense.nextDueDate, frequency, nextDue);

  // Saving starts in the cycle after it was last due. A bill added since then starts in the
  // cycle it was added, so it never claims money nobody set aside.
  let spanStart = addDays(cycleContaining(rule, lastDue).endDate, 1);
  if (expense.createdAt) {
    const added = cycleContaining(rule, expense.createdAt).startDate;
    if (added > spanStart) spanStart = added;
  }
  if (spanStart > cycleStart) spanStart = cycleStart;

  const spanCycles = Math.max(1, paydaysBetween(rule, spanStart, nextDue).length);
  const position = Math.min(
    spanCycles,
    Math.max(1, paydaysBetween(rule, spanStart, cycleStart).length)
  );
  return {
    reserved: amount.div(spanCycles).mul(position),
    dueDates,
    dueDate: nextDue,
    spanCycles,
    position,
  };
}

/**
 * How much of that is still needed after `payments` payments this cycle. A weekly bill that
 * has been paid once this month still needs money for the other weeks.
 */
export function stillNeeded(
  reservation: CycleReservation,
  payments: number
): { amount: Prisma.Decimal; nextDue: Date | null } {
  const { reserved, dueDates, dueDate } = reservation;
  if (payments === 0) return { amount: reserved, nextDue: dueDate };
  const left = Math.max(0, dueDates.length - payments);
  return {
    amount: left ? reserved.div(dueDates.length).mul(left) : new Prisma.Decimal(0),
    nextDue: dueDates[payments] ?? dueDates[dueDates.length - 1] ?? dueDate,
  };
}

/** Counts the transactions that carry a bill's words. */
export function countPayments(
  merchantPattern: string | null,
  transactions: { name: string | null; merchantName: string | null }[]
): number {
  const pattern = (merchantPattern ?? "").toUpperCase();
  if (!pattern) return 0;
  return transactions.filter((tx) =>
    `${tx.name ?? ""} ${tx.merchantName ?? ""}`.toUpperCase().includes(pattern)
  ).length;
}
