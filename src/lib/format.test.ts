import { describe, expect, it } from "vitest";

import { formatCompactMoney, formatDate, formatMoney, formatPlaidDate } from "@/lib/format";

describe("date formatting", () => {
  it("preserves Plaid calendar dates stored at UTC midnight in Pacific time", () => {
    const previousTimezone = process.env.TZ;
    process.env.TZ = "America/Los_Angeles";

    try {
      const value = "2026-05-08T00:00:00.000Z";

      expect(formatDate(value)).toBe("May 7, 2026");
      expect(formatPlaidDate(value)).toBe("May 8, 2026");
    } finally {
      process.env.TZ = previousTimezone;
    }
  });
});

describe("money formatting", () => {
  it("puts the sign before the dollar sign", () => {
    expect(formatMoney(-39.38)).toBe("−$39.38");
    expect(formatMoney(28.75, { sign: true })).toBe("+$28.75");
    expect(formatMoney(0, { sign: true })).toBe("$0.00");
    expect(formatMoney(-1234.5, { ccy: false })).toBe("−1,234.50");
  });

  it("shortens large amounts", () => {
    expect(formatCompactMoney(18_940)).toBe("$18.9k");
    expect(formatCompactMoney(-2_500)).toBe("−$2.5k");
    expect(formatCompactMoney(-12)).toBe("−$12");
  });
});
