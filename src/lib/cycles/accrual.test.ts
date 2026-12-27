import { describe, expect, it } from "vitest";

import { computeAccrualPerCycle } from "@/lib/cycles/accrual";
import { PAY_FREQUENCIES } from "@/lib/cycles/pay-rule";
import { FREQUENCIES } from "@/lib/cycles/types";

describe("computeAccrualPerCycle", () => {
  it("splits a bill between the paydays in its month or year", () => {
    const share = (amount: number, bill: (typeof FREQUENCIES)[number]) =>
      PAY_FREQUENCIES.map((pay) => Number(computeAccrualPerCycle(amount, bill, pay)));
    // Paid weekly, every two weeks, twice a month, monthly.
    expect(share(1200, "monthly")).toEqual([300, 600, 600, 1200]);
    expect(share(15600, "annual")).toEqual([300, 600, 650, 1300]);
    expect(share(120, "biweekly")).toEqual([60, 120, 130, 260]);
    expect(share(60, "weekly")).toEqual([60, 120, 130, 260]);
  });
});
