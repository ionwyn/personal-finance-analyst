import { describe, expect, it } from "vitest";

import { buildRecap, monthDays, type RecapTxn, shiftMonth } from "@/lib/recap/recap";

const txn = (date: string, amount: number, rest: Partial<RecapTxn> = {}): RecapTxn => ({
  date,
  amount,
  merchant: "Cafe",
  category: "Food",
  isBill: false,
  ...rest,
});
const build = (
  spending: RecapTxn[],
  today = "2026-12-10",
  firstDate: string | null = "2026-08-15"
) => buildRecap({ month: "2026-12", today, spending, incomeThisMonth: 3000, firstDate });

describe("monthly recap", () => {
  it("knows its calendar", () => {
    expect(monthDays("2028-02")).toHaveLength(29);
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
  });

  it("counts no-spend days and streaks, leaving bills and today's unknown out", () => {
    const recap = build([
      txn("2026-12-01", 2500, { isBill: true }), // rent day is still a no-spend day
      txn("2026-12-04", 20),
      txn("2026-12-07", 5),
    ]);
    // 1,2,3 · 5,6 · 8,9 — the 10th isn't over yet.
    expect(recap.noSpendDays).toBe(7);
    expect(recap.longestStreak).toBe(3);
    expect(recap.currentStreak).toBe(2);
    expect(recap.spent).toBe(2525);
    expect(recap.days[0]).toMatchObject({ spent: 0, bills: 2500, level: 0 });
    expect(recap.days[20].isFuture).toBe(true);
    expect(recap.days.filter((day) => day.isToday).map((day) => day.date)).toEqual(["2026-12-10"]);
  });

  it("a purchase today ends the current streak", () => {
    expect(build([txn("2026-12-10", 4)]).currentStreak).toBe(0);
  });

  it("compares with the same days of full months only", () => {
    const recap = build([
      txn("2026-12-05", 100),
      txn("2026-11-05", 200),
      txn("2026-11-25", 999), // later in the month than today
      txn("2026-10-05", 100),
      txn("2026-09-05", 300),
    ]);
    expect(recap.usualSpent).toBe(200);
    // History starting mid-August leaves September to November as full months.
    expect(build([txn("2026-12-05", 100)], "2026-12-10", "2026-11-20").usualSpent).toBeNull();
  });

  it("ranks days, places and movers", () => {
    const recap = build([
      txn("2026-12-01", 10),
      txn("2026-12-02", 20),
      txn("2026-12-03", 30),
      txn("2026-12-04", 400, { merchant: "Airline", category: "Travel" }),
      txn("2026-11-04", 30),
    ]);
    expect(recap.days.slice(0, 5).map((d) => d.level)).toEqual([1, 2, 3, 4, 0]);
    expect(recap.biggestDay).toEqual({ date: "2026-12-04", spent: 400 });
    expect(recap.biggestPurchase?.merchant).toBe("Airline");
    expect(recap.favourites[0]).toEqual({ merchant: "Cafe", visits: 3, spent: 60 });
    expect(recap.movers[0]).toEqual({ category: "Travel", now: 400, usual: 0 });
  });

  it("refunds lower the total without erasing the day", () => {
    const recap = build([txn("2026-12-03", 50), txn("2026-12-03", -50)]);
    expect(recap.spent).toBe(0);
    expect(recap.days[2].spent).toBe(50);
  });
});
