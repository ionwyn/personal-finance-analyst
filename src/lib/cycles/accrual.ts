import { Prisma } from "@prisma/client";

import { CYCLES_PER, type PayFrequency } from "@/lib/cycles/pay-rule";
import type { Frequency } from "@/lib/cycles/types";

/** What a bill comes to per pay cycle, on average. */
export function computeAccrualPerCycle(
  amount: Prisma.Decimal | number,
  frequency: Frequency,
  payFrequency: PayFrequency
): Prisma.Decimal {
  const decimal = typeof amount === "number" ? new Prisma.Decimal(amount) : amount;
  const cycles = CYCLES_PER[payFrequency];
  switch (frequency) {
    case "monthly":
      return decimal.div(cycles.month);
    case "annual":
      return decimal.div(cycles.year);
    case "biweekly":
      return decimal.mul(26).div(cycles.year);
    case "weekly":
      return decimal.mul(52).div(cycles.year);
    default: {
      const exhaustive: never = frequency;
      throw new Error(`Unknown frequency: ${exhaustive as string}`);
    }
  }
}
