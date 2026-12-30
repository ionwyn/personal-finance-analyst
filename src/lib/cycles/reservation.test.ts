import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";

import { cyclesBetween, type PayRule } from "@/lib/cycles/pay-rule";
import {
  computeCycleReservation as reserveFor,
  countPayments,
  matchPayments,
  stillNeeded,
  nextOccurrenceOnOrAfter,
  previousOccurrenceBefore,
  occurrencesInRange,
  type ReservationExpense,
} from "@/lib/cycles/reservation";

const DAY_MS = 24 * 60 * 60 * 1000;
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));

/** Build `count` consecutive 14-day cycles starting at `start`. */
function buildCycles(start: Date, count: number, lengthDays = 14) {
  const cycles: { startDate: Date; endDate: Date }[] = [];
  for (let i = 0; i < count; i += 1) {
    const s = new Date(start.getTime() + i * lengthDays * DAY_MS);
    const e = new Date(s.getTime() + (lengthDays - 1) * DAY_MS);
    cycles.push({ startDate: s, endDate: e });
  }
  return cycles;
}

const num = (d: Prisma.Decimal) => Number(d.toString());

/** Paid every two weeks, starting with the cycle in question. */
const computeCycleReservation = (
  expense: ReservationExpense,
  cycle: { startDate: Date; endDate: Date },
  rule: PayRule = { frequency: "biweekly", anchor: cycle.startDate }
) => {
  const reservation = reserveFor(expense, cycle, rule);
  return { ...reservation, isDueCycle: reservation.dueDates.length > 0 };
};

describe("occurrence projection", () => {
  it("projects monthly occurrences across a range on the anchor day", () => {
    const exp = { nextDueDate: utc(2026, 6, 15), frequency: "monthly" };
    const occ = occurrencesInRange(exp, utc(2026, 1, 1), utc(2026, 4, 30)).map((d) =>
      d.toISOString().slice(0, 10)
    );
    expect(occ).toEqual(["2026-01-15", "2026-02-15", "2026-03-15", "2026-04-15"]);
  });

  it("projects an annual occurrence once per year on month+day", () => {
    const exp = { nextDueDate: utc(2026, 11, 3), frequency: "annual" };
    const occ = occurrencesInRange(exp, utc(2025, 1, 1), utc(2027, 12, 31)).map((d) =>
      d.toISOString().slice(0, 10)
    );
    expect(occ).toEqual(["2025-11-03", "2026-11-03", "2027-11-03"]);
  });

  it("clamps the day to the month length (31st → Feb)", () => {
    const exp = { nextDueDate: utc(2026, 1, 31), frequency: "monthly" };
    const occ = occurrencesInRange(exp, utc(2026, 2, 1), utc(2026, 2, 28)).map((d) =>
      d.toISOString().slice(0, 10)
    );
    expect(occ).toEqual(["2026-02-28"]);
  });

  it("projects forward even when nextDueDate is in the past", () => {
    const next = nextOccurrenceOnOrAfter(utc(2020, 6, 10), "monthly", utc(2026, 6, 1));
    expect(next.toISOString().slice(0, 10)).toBe("2026-06-10");
  });

  it("handles biweekly phase via fixed-day stepping", () => {
    const next = nextOccurrenceOnOrAfter(utc(2026, 6, 1), "biweekly", utc(2026, 6, 2));
    expect(next.toISOString().slice(0, 10)).toBe("2026-06-15");
    const prev = previousOccurrenceBefore(utc(2026, 6, 1), "biweekly", utc(2026, 6, 15));
    expect(prev.toISOString().slice(0, 10)).toBe("2026-06-01");
  });
});

describe("computeCycleReservation — monthly cumulative pot", () => {
  const rent: ReservationExpense = {
    amount: 1300,
    frequency: "monthly",
    nextDueDate: utc(2026, 6, 30),
    accrualPerCycle: 650,
  };

  it("ramps the pot up to the full amount, with the due cycle at full", () => {
    // 6 consecutive cycles around two month-end occurrences (May 30 / Jun 30).
    const cycles = buildCycles(utc(2026, 5, 4), 6);
    const results = cycles.map((c) => computeCycleReservation(rent, c));

    // Find the cycle that actually contains the Jun 30 occurrence.
    const dueIdx = results.findIndex(
      (r, i) => r.isDueCycle && cycles[i].startDate >= utc(2026, 6, 1)
    );
    expect(dueIdx).toBeGreaterThan(0);
    expect(num(results[dueIdx].reserved)).toBe(1300); // Principle 1: full at due

    const due = results[dueIdx];
    // The cycles leading up to it ramp as k / spanCycles × amount, k = 1..N-1.
    const ramp = results.slice(dueIdx - (due.spanCycles - 1), dueIdx);
    ramp.forEach((r, k) => {
      expect(num(r.reserved)).toBeCloseTo((1300 * (k + 1)) / due.spanCycles, 6);
      expect(r.isDueCycle).toBe(false);
    });
    // Monotonic non-decreasing into the due cycle, and never over the full amount.
    for (let i = dueIdx - (due.spanCycles - 1); i <= dueIdx; i += 1) {
      expect(num(results[i].reserved)).toBeLessThanOrEqual(1300 + 1e-9);
      if (i > dueIdx - (due.spanCycles - 1)) {
        expect(num(results[i].reserved)).toBeGreaterThan(num(results[i - 1].reserved));
      }
    }
  });
});

describe("computeCycleReservation — annual cumulative pot", () => {
  const tax: ReservationExpense = {
    amount: 2600,
    frequency: "annual",
    nextDueDate: utc(2026, 12, 1),
    accrualPerCycle: 100,
  };

  it("reserves the full amount in the due cycle", () => {
    const cycles = buildCycles(utc(2026, 11, 24), 1); // contains Dec 1
    const r = computeCycleReservation(tax, cycles[0]);
    expect(r.isDueCycle).toBe(true);
    expect(num(r.reserved)).toBe(2600);
  });

  it("ramps a small early-year pot far below the full amount", () => {
    const early = { startDate: utc(2026, 3, 2), endDate: utc(2026, 3, 15) };
    const late = { startDate: utc(2026, 11, 10), endDate: utc(2026, 11, 23) };
    const rEarly = computeCycleReservation(tax, early);
    const rLate = computeCycleReservation(tax, late);
    expect(rEarly.isDueCycle).toBe(false);
    expect(num(rEarly.reserved)).toBeGreaterThan(0);
    expect(num(rEarly.reserved)).toBeLessThan(num(rLate.reserved)); // pot grows over the year
    expect(num(rLate.reserved)).toBeLessThan(2600); // still under full just before due
    expect(rEarly.spanCycles).toBeGreaterThanOrEqual(24); // ~26 cycles/year
  });
});

describe("computeCycleReservation — sub-cycle frequencies & fallback", () => {
  it("reserves the full per-occurrence amount each cycle for biweekly", () => {
    const exp: ReservationExpense = {
      amount: 150,
      frequency: "biweekly",
      nextDueDate: utc(2026, 6, 1),
      accrualPerCycle: 150,
    };
    const cycle = { startDate: utc(2026, 6, 1), endDate: utc(2026, 6, 14) };
    const r = computeCycleReservation(exp, cycle);
    expect(num(r.reserved)).toBe(150);
    expect(r.isDueCycle).toBe(true);
  });

  it("reserves two occurrences per cycle for weekly", () => {
    const exp: ReservationExpense = {
      amount: 75,
      frequency: "weekly",
      nextDueDate: utc(2026, 6, 1),
      accrualPerCycle: 150,
    };
    const cycle = { startDate: utc(2026, 6, 1), endDate: utc(2026, 6, 14) };
    const r = computeCycleReservation(exp, cycle);
    expect(num(r.reserved)).toBe(150); // 75 × 2
  });

  it("falls back to the flat accrual slice when nextDueDate is null", () => {
    const exp: ReservationExpense = {
      amount: 2600,
      frequency: "annual",
      nextDueDate: null,
      accrualPerCycle: 100,
    };
    const cycle = { startDate: utc(2026, 6, 1), endDate: utc(2026, 6, 14) };
    const r = computeCycleReservation(exp, cycle);
    expect(num(r.reserved)).toBe(100);
    expect(r.isDueCycle).toBe(false);
    expect(r.dueDate).toBeNull();
  });
});

describe("setting money aside on other pay schedules", () => {
  const rent = (nextDueDate: Date): ReservationExpense => ({
    amount: 1200,
    frequency: "monthly",
    nextDueDate,
    accrualPerCycle: 0,
  });
  const reservedOver = (rule: PayRule, expense: ReservationExpense, from: Date, to: Date) =>
    cyclesBetween(rule, from, to).map((cycle) => num(reserveFor(expense, cycle, rule).reserved));

  it("saves half of the rent from each of two paydays a month", () => {
    const rule: PayRule = { frequency: "semimonthly", days: [15, 31], weekend: "before" };
    // Cycles run from the 15th and from the end of the month; rent leaves on the 1st.
    expect(reservedOver(rule, rent(utc(2026, 9, 1)), utc(2026, 8, 31), utc(2026, 10, 14))).toEqual([
      1200, 600, 1200,
    ]);
  });

  it("sets aside all of it each month when paid monthly", () => {
    const rule: PayRule = { frequency: "monthly", days: [31], weekend: "before" };
    const reserved = reservedOver(rule, rent(utc(2026, 1, 1)), utc(2026, 1, 1), utc(2026, 12, 30));
    expect(new Set(reserved)).toEqual(new Set([1200]));
  });

  it("saves a quarter a week when paid weekly", () => {
    const rule: PayRule = { frequency: "weekly", anchor: utc(2026, 9, 4) };
    // Four paydays between September 1 and October 1, the last cycle being the one it's due in.
    expect(reservedOver(rule, rent(utc(2026, 9, 1)), utc(2026, 9, 4), utc(2026, 10, 1))).toEqual([
      300, 600, 900, 1200,
    ]);
  });

  it("counts both times when a weekend puts two due dates in one cycle", () => {
    // March 1 2026 is a Sunday, so that pay comes on February 27, before the bill on the 28th.
    const rule: PayRule = { frequency: "monthly", days: [1], weekend: "before" };
    const bill = rent(utc(2026, 2, 28));
    const [cycle] = cyclesBetween(rule, utc(2026, 2, 27), utc(2026, 2, 27));
    expect(num(reserveFor(bill, cycle, rule).reserved)).toBe(2400);
  });

  it("keeps money for the weeks still to come once a weekly bill was paid", () => {
    const rule: PayRule = { frequency: "monthly", days: [1], weekend: "none" };
    const bill = { ...rent(utc(2026, 6, 5)), amount: 50, frequency: "weekly" };
    const [cycle] = cyclesBetween(rule, utc(2026, 6, 1), utc(2026, 6, 1));
    const reservation = reserveFor(bill, cycle, rule);
    const after = (count: number) => {
      const payments = Array.from({ length: count }, () => ({ date: utc(2026, 6, 9), amount: 50 }));
      const paid = matchPayments(bill, [{ ...cycle, payments, settled: null }]);
      const { amount, nextDue } = stillNeeded(reservation, (due) => paid.has(due.getTime()));
      return [num(amount), nextDue?.getUTCDate()];
    };
    expect([0, 1, 3, 4, 9].map(after)).toEqual([
      [200, 5],
      [150, 12],
      [50, 26],
      [0, 26],
      [0, 26],
    ]);
  });

  it("recognises payments by the bill's words, and none without words", () => {
    const seen = [
      { name: "ROGERS WIRELESS 123", merchantName: null },
      { name: "Payment", merchantName: "Rogers" },
      { name: "Other", merchantName: null },
    ];
    expect(countPayments("rogers", seen)).toBe(2);
    expect(countPayments(null, seen)).toBe(0);
  });
});

describe("which due date a payment was for", () => {
  const biweekly: PayRule = { frequency: "biweekly", anchor: utc(2026, 12, 18) };
  const monthly: PayRule = { frequency: "monthly", days: [1], weekend: "none" };
  const iso = (date: Date) => date.toISOString().slice(0, 10);

  /** "paid on" → "due on", for payments like ["2026-12-30", 1300]. */
  function match(
    rule: PayRule,
    bill: { due: string; amount?: number; frequency?: string },
    payments: [string, number?][],
    settledOn: string[] = []
  ) {
    const amount = bill.amount ?? 1300;
    const on = (date: string) => new Date(`${date}T00:00:00Z`);
    const all = payments.map(([date, paid]) => ({ date: on(date), amount: paid ?? amount }));
    const cycles = cyclesBetween(rule, utc(2026, 10, 1), utc(2027, 1, 14)).map((cycle) => {
      const covers = ({ date }: { date: Date }) => date >= cycle.startDate && date <= cycle.endDate;
      const settled = settledOn.map((date) => ({ date: on(date), amount })).find(covers) ?? null;
      return { ...cycle, payments: all.filter(covers), settled };
    });
    const paid = matchPayments(
      { amount, frequency: bill.frequency ?? "monthly", nextDueDate: on(bill.due) },
      cycles
    );
    return [...paid].map(([due, payment]) => [iso(payment.date), iso(new Date(due))]);
  }

  it("is the one in its own cycle, however late it comes", () => {
    expect(match(biweekly, { due: "2026-12-20" }, [["2026-12-31"]])).toEqual([
      ["2026-12-31", "2026-12-20"],
    ]);
    // 23 days late, and only 8 days before the next one.
    expect(match(monthly, { due: "2026-12-05" }, [["2026-12-28"]])).toEqual([
      ["2026-12-28", "2026-12-05"],
    ]);
  });

  it("is the nearest one when the bill isn't due in the cycle", () => {
    expect(match(biweekly, { due: "2027-01-01" }, [["2026-12-20"]])).toEqual([
      ["2026-12-20", "2027-01-01"],
    ]);
    expect(match(biweekly, { due: "2026-12-16" }, [["2026-12-19"]])).toEqual([
      ["2026-12-19", "2026-12-16"],
    ]);
    // More than two weeks from either.
    expect(match(biweekly, { due: "2026-12-05" }, [["2026-12-20"]])).toEqual([]);
  });

  it("is next month's rent when it's paid the day before, every month", () => {
    const early: [string][] = [["2026-10-31"], ["2026-11-30"], ["2026-12-31"]];
    expect(match(monthly, { due: "2027-01-01" }, early)).toEqual([
      ["2026-10-31", "2026-11-01"],
      ["2026-11-30", "2026-12-01"],
      ["2026-12-31", "2027-01-01"],
    ]);
    // Still right after a month that was paid in a way nobody saw.
    expect(match(monthly, { due: "2027-01-01" }, [["2026-10-31"], ["2026-12-31"]])).toEqual([
      ["2026-10-31", "2026-11-01"],
      ["2026-12-31", "2027-01-01"],
    ]);
  });

  it("is the week before when it comes a few days late, and leaves this week unpaid", () => {
    const weekly = { due: "2026-12-31", amount: 50, frequency: "weekly" };
    const late: [string][] = [["2026-12-26"], ["2027-01-02"], ["2027-01-09"]];
    expect(match(biweekly, weekly, late)).toEqual([
      ["2026-12-26", "2026-12-24"],
      ["2027-01-02", "2026-12-31"],
      ["2027-01-09", "2027-01-07"],
    ]);
  });

  it("is never one that's already paid", () => {
    const twice: [string][] = [["2026-12-29"], ["2026-12-30"]];
    expect(match(biweekly, { due: "2027-01-01" }, twice)).toEqual([["2026-12-29", "2027-01-01"]]);
  });

  it("is only in another cycle when it's about the same amount", () => {
    const pays = (amount: number) =>
      match(biweekly, { due: "2027-01-02", amount: 28 }, [["2026-12-30", amount]]).length;
    expect([3, 13, 14, 28, 56, 57].map(pays)).toEqual([0, 0, 1, 1, 1, 0]);
    // In its own cycle the amount can be anything, as bills vary.
    expect(match(biweekly, { due: "2026-12-30", amount: 28 }, [["2026-12-30", 3]])).toHaveLength(1);
  });

  it("covers every week of a cycle that was marked as paid, and nothing after it", () => {
    const weekly = { due: "2026-12-18", amount: 50, frequency: "weekly" };
    // The bank's own row for it, arriving later, doesn't pay for another week.
    expect(match(biweekly, weekly, [["2026-12-31"]], ["2026-12-29"])).toEqual([
      ["2026-12-29", "2026-12-18"],
      ["2026-12-29", "2026-12-25"],
    ]);
  });
});
