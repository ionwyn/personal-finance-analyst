import { describe, expect, it } from "vitest";

import { type DebtInput, simulatePayoff } from "@/lib/planning/debt";
import {
  forecastCash,
  type ForecastEvent,
  judgeWhatIf,
  measureEverydaySpending,
} from "@/lib/planning/forecast";
import { checkFinancialHealth } from "@/lib/planning/health";
import { projectLongTerm, realReturn } from "@/lib/planning/longterm";
import { detectPaySchedule, payScheduleFrom, upcomingPaydays } from "@/lib/planning/pay-schedule";

const today = "2026-12-22";
const event = (date: string, amount: number): ForecastEvent => ({
  date,
  amount,
  label: "x",
  kind: amount > 0 ? "income" : "bill",
});

describe("cash forecast", () => {
  const base = {
    today,
    days: 30,
    startBalance: 1000,
    everyday: { perDay: 10, weeklyDeviation: 70 },
    lowBalanceAlert: 500,
  };

  it("applies events on their day and everyday spending from tomorrow", () => {
    const f = forecastCash({
      ...base,
      events: [event("2026-12-24", -600), event("2027-01-02", 2000)],
    });
    expect(f.points[0].balance).toBe(1000);
    expect(f.points[2]).toMatchObject({ date: "2026-12-24", balance: 380 });
    expect(f.firstBelowAlert).toBe("2026-12-24");
    expect(f.lowest).toEqual({ date: "2027-01-01", balance: 300 });
    expect(f.endBalance).toBeCloseTo(1000 - 600 + 2000 - 300);
    expect(f.totals).toEqual({ income: 2000, bills: 600, everyday: 300 });
  });

  it("widens the range with the square root of time", () => {
    const f = forecastCash({ ...base, events: [] });
    expect(f.points[0].high - f.points[0].low).toBe(0);
    expect(f.points[7].high - f.points[7].balance).toBeCloseTo(70);
    expect(f.points[28].high - f.points[28].balance).toBeCloseTo(140);
  });

  it("judges a purchase against the user's own cushion", () => {
    const run = (cost: number) =>
      judgeWhatIf(forecastCash({ ...base, events: [event("2026-12-23", -cost)] }), 500).tone;
    expect(run(100)).toBe("good");
    expect(run(400)).toBe("caution");
    expect(run(900)).toBe("bad");
  });
});

describe("everyday spending", () => {
  it("averages whole weeks and ignores weeks before the account was linked", () => {
    const totals = new Map([
      ["2026-12-21", 70],
      ["2026-12-14", 140],
    ]);
    const measured = measureEverydaySpending(totals, today);
    expect(measured.weeksMeasured).toBe(2);
    expect(measured.perDay).toBeCloseTo(15);
  });

  it("is zero with no history rather than NaN", () => {
    expect(measureEverydaySpending(new Map(), today)).toEqual({
      perDay: 0,
      weeklyDeviation: 0,
      weeksMeasured: 0,
    });
  });
});

describe("pay schedule", () => {
  const pay = (dates: string[], amount = 2000, name = "ACME PAYROLL 0042") =>
    dates.map((date) => ({ date, name, amount }));

  it("finds biweekly pay and picks up a raise", () => {
    const schedule = detectPaySchedule([
      ...pay(["2026-10-02", "2026-10-16", "2026-10-30"]),
      ...pay(["2026-11-13", "2026-11-27", "2026-12-11"], 2200),
      { date: "2026-12-01", name: "E-TRANSFER SAM", amount: 5000 },
    ]);
    expect(schedule).toMatchObject({
      rule: { frequency: "biweekly" },
      amount: 2200,
      lastDate: "2026-12-11",
    });
    expect(upcomingPaydays(schedule!, today, "2027-01-31")).toEqual([
      "2026-12-25",
      "2027-01-08",
      "2027-01-22",
    ]);
  });

  it("keeps month-end pay at month end", () => {
    // October 31 is a Saturday. Some banks still date the deposit that day.
    const schedule = detectPaySchedule(pay(["2026-08-31", "2026-09-30", "2026-10-31"]));
    expect(schedule?.rule).toEqual({ frequency: "monthly", days: [31], weekend: "none" });
    expect(upcomingPaydays(schedule!, today, "2027-03-31")).toEqual([
      "2026-12-31",
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
    ]);
  });

  it("tells twice a month from every two weeks", () => {
    // The 15th and the last day, or the Friday before when that's a weekend.
    const twice = ["08-14", "08-31", "09-15", "09-30", "10-15", "10-30", "11-13", "11-30"];
    expect(detectPaySchedule(pay(twice.map((d) => `2026-${d}`)))?.rule).toEqual({
      frequency: "semimonthly",
      days: [15, 31],
      weekend: "before",
    });
    const firstAndFifteenth = ["09-01", "09-15", "10-01", "10-15", "11-02", "11-16", "12-01"];
    expect(detectPaySchedule(pay(firstAndFifteenth.map((d) => `2026-${d}`)))?.rule).toEqual({
      frequency: "semimonthly",
      days: [1, 15],
      weekend: "after",
    });
    // A holiday moved one of these by a day.
    const biweekly = ["2026-10-02", "2026-10-16", "2026-10-29", "2026-11-13", "2026-11-27"];
    expect(detectPaySchedule(pay(biweekly))?.rule.frequency).toBe("biweekly");
  });

  it("takes the days from the settings and the amount from the deposits", () => {
    const rule = { frequency: "monthly", days: [15], weekend: "before" } as const;
    const deposits = [
      { date: "2026-11-13", name: "JOB", amount: 3000 },
      { date: "2026-11-20", name: "JOB", amount: 9000 },
      { date: "2026-12-15", name: "JOB", amount: 3200 },
      { date: "2026-12-15", name: "REFUND", amount: 20 },
    ];
    const schedule = payScheduleFrom(deposits, { ...rule, days: [...rule.days] });
    expect(schedule).toMatchObject({ amount: 3100, lastDate: "2026-12-15", source: "settings" });
    expect(upcomingPaydays(schedule!, "2026-12-15", "2027-02-28")).toEqual([
      "2027-01-15",
      "2027-02-15",
    ]);
  });

  it("doesn't mistake irregular deposits for pay", () => {
    expect(
      detectPaySchedule(pay(["2026-10-02", "2026-10-05", "2026-11-28", "2026-12-20"]))
    ).toBeNull();
    expect(detectPaySchedule(pay(["2026-12-01", "2026-12-15"]))).toBeNull();
  });
});

describe("debt payoff", () => {
  const debts: DebtInput[] = [
    { id: "card", name: "Card", balance: 6000, aprPct: 20, minPayment: 150 },
    { id: "loan", name: "Loan", balance: 2000, aprPct: 6, minPayment: 60 },
  ];

  it("matches the standard amortization formula for one debt", () => {
    const [balance, rate, payment] = [6000, 0.2 / 12, 250];
    const expected = Math.ceil(-Math.log(1 - (balance * rate) / payment) / Math.log(1 + rate));
    expect(simulatePayoff([debts[0]], 100, "avalanche").months).toBe(expected);
  });

  it("avalanche costs least; snowball clears the first debt soonest", () => {
    const avalanche = simulatePayoff(debts, 200, "avalanche");
    const snowball = simulatePayoff(debts, 200, "snowball");
    const minimum = simulatePayoff(debts, 200, "minimum");
    expect(avalanche.totalInterest).toBeLessThan(snowball.totalInterest);
    expect(snowball.totalInterest).toBeLessThan(minimum.totalInterest);
    expect(snowball.payoffs[0].id).toBe("loan");
    expect(snowball.payoffs[0].month).toBeLessThan(avalanche.payoffs[0].month);
    expect(avalanche.payoffs[0].id).toBe("card");
  });

  it("conserves money: payments equal principal plus interest", () => {
    const result = simulatePayoff([{ ...debts[0], aprPct: 0 }], 0, "avalanche");
    expect(result.totalInterest).toBe(0);
    expect(result.months).toBe(40);
  });

  it("says so when payments don't cover the interest", () => {
    const stuck = simulatePayoff([{ ...debts[0], minPayment: 50 }], 0, "minimum");
    expect(stuck.months).toBeNull();
    expect(stuck.balances.length).toBeLessThan(20);
  });

  it("handles having no debts", () => {
    expect(simulatePayoff([], 100, "avalanche")).toMatchObject({ months: 0, totalInterest: 0 });
  });
});

describe("long-term projection", () => {
  const input = {
    startingAmount: 50_000,
    monthlyContribution: 1500,
    annualSpending: 48_000,
    annualReturnPct: 6,
    inflationPct: 2,
    withdrawalRatePct: 4,
    years: 40,
  };

  it("centres on the deterministic answer", () => {
    const r = realReturn(6, 2);
    const mean = 50_000 * (1 + r) ** 20 + 18_000 * (((1 + r) ** 20 - 1) / r) * Math.sqrt(1 + r);
    const { bands } = projectLongTerm(input);
    // The median sits a little under the mean when returns compound unevenly.
    expect(bands[20].middle).toBeGreaterThan(mean * 0.8);
    expect(bands[20].middle).toBeLessThan(mean * 1.02);
  });

  it("orders its bands, is repeatable, and reports when the target is reached", () => {
    const a = projectLongTerm(input);
    expect(a).toEqual(projectLongTerm(input));
    expect(a.target).toBe(1_200_000);
    for (const b of a.bands) {
      expect(b.low).toBeLessThanOrEqual(b.middle);
      expect(b.middle).toBeLessThanOrEqual(b.high);
    }
    expect(a.yearsToTarget).toBeGreaterThan(20);
    expect(a.chanceByYear[a.yearsToTarget!]).toBeGreaterThanOrEqual(0.5);
    expect(projectLongTerm({ ...input, years: 5 }).yearsToTarget).toBeNull();
  });
});

describe("financial health", () => {
  it("leaves out checks it has no data for", () => {
    const report = checkFinancialHealth({
      cash: 9000,
      monthlySpending: 3000,
      monthlyIncome: 0,
      monthsMeasured: 6,
      cardOwed: 0,
      cardLimit: 0,
      lowestForecast: null,
      lowBalanceAlert: 500,
    });
    expect(report.checks.map((c) => c.id)).toEqual(["cushion"]);
    expect(report.score).toBe(50);
  });

  it("has no score at all without data", () => {
    const empty = {
      cash: 0,
      monthlySpending: 0,
      monthlyIncome: 0,
      monthsMeasured: 0,
      cardOwed: 0,
      cardLimit: 0,
    };
    expect(
      checkFinancialHealth({ ...empty, lowestForecast: null, lowBalanceAlert: 0 }).score
    ).toBeNull();
  });
});
