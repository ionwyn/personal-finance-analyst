import { describe, expect, it } from "vitest";

import {
  assembleCashForecast,
  serializeCashForecast,
  serializeCheckup,
  serializeDebtPayoff,
} from "@/lib/assistant/planning";
import { DEFAULT_PLAN_SETTINGS, type PlanData } from "@/lib/planning/getPlanData";

const plan: PlanData = {
  today: "2026-12-22",
  forecast: {
    startBalance: 2000,
    accountNames: ["Chequing"],
    savingsBalance: 900,
    events: [{ date: "2026-12-28", label: "Rent", amount: -1200, kind: "bill" }],
    everyday: { perDay: 0, weeklyDeviation: 0, weeksMeasured: 13 },
    pay: null,
    unconfirmedBills: 1,
    undatedBills: [],
    cardDateAssumed: false,
  },
  debts: [
    { id: "a", accountId: null, name: "Visa", balance: 1000, aprPct: 20, minPayment: 50 },
    { id: null, accountId: "x", name: "Loan", balance: 500, aprPct: null, minPayment: null },
  ],
  longTerm: { investments: 0, measuredContribution: 0, measuredAnnualSpending: 0 },
  monthly: { income: 4000, spending: 3000, monthsMeasured: 5 },
  health: { score: 62, checks: [] },
  settings: DEFAULT_PLAN_SETTINGS,
};

describe("planning evidence", () => {
  it("answers an affordability question with a verdict and the numbers behind it", () => {
    const evidence = serializeCashForecast(
      assembleCashForecast(plan, { targetAmount: 600, to: "2026-12-30" }),
      "CAD"
    );
    expect(evidence).toContain("Lowest point: CAD 800.00 on 2026-12-28");
    expect(evidence).toContain("PURCHASE CHECK (CAD 600.00 on 2026-12-30)");
    expect(evidence).toContain("VERDICT: It fits, but dips into your cushion");
    expect(evidence).toContain("Lowest point with the purchase: CAD 200.00");
    expect(evidence).toContain("1 possible bills aren't confirmed");
  });

  it("keeps a purchase date inside the forecast", () => {
    const on = (to: string) => assembleCashForecast(plan, { targetAmount: 1, to }).purchase?.date;
    expect(on("2025-01-01")).toBe("2026-12-23");
    expect(on("2030-01-01")).toBe("2027-02-20");
  });

  it("compares payoff plans and says what it can't include", () => {
    const evidence = serializeDebtPayoff(plan, { targetAmount: 100 }, "CAD");
    expect(evidence).toContain("Loan: CAD 500.00 (interest rate and minimum payment not entered)");
    expect(evidence).toContain("with CAD 100.00 extra a month");
    expect(evidence).toMatch(/Highest rate first: paid off in 8 months/);
  });

  it("sums up a checkup", () => {
    expect(serializeCheckup(plan, [], "CAD")).toContain("62 out of 100");
  });
});
