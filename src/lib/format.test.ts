import { describe, expect, it } from "vitest";

import {
  formatAxisMoney,
  formatCompactMoney,
  formatCurrency,
  formatDate,
  formatMoney,
  formatMonthDay,
  formatPlaidDate,
  formatYearMonth,
} from "@/lib/format";

describe("date formatting", () => {
  it("preserves Plaid calendar dates stored at UTC midnight in Pacific time", () => {
    const previousTimezone = process.env.TZ;
    process.env.TZ = "America/Los_Angeles";

    try {
      const value = "2026-05-08T00:00:00.000Z";

      expect(formatDate(value)).toBe("May 7, 2026");
      expect(formatPlaidDate(value)).toBe("May 8, 2026");
      expect(formatMonthDay(value)).toBe("May 8");
      expect(formatMonthDay("2026-05-08")).toBe("May 8");
      expect(formatYearMonth("2026-05-01")).toBe("2026-05");
    } finally {
      process.env.TZ = previousTimezone;
    }
  });
});

describe("money formatting", () => {
  it("tells the steps of a chart apart", () => {
    expect([0, 0.25, 250, 2500, 10_000, -7500, 1_250_000].map(formatAxisMoney)).toEqual([
      "$0",
      "$0.25",
      "$250",
      "$2.5k",
      "$10k",
      "−$7.5k",
      "$1.3M",
    ]);
  });

  it("puts the sign before the dollar sign", () => {
    expect(formatMoney(-39.38)).toBe("−$39.38");
    expect(formatMoney(28.75, { sign: true })).toBe("+$28.75");
    expect(formatMoney(0, { sign: true })).toBe("$0.00");
    expect(formatMoney(-1234.5, { ccy: false })).toBe("−1,234.50");
  });

  it("gives no sign to what rounds to nothing", () => {
    expect(formatMoney(-0.004, { sign: true })).toBe("$0.00");
    expect(formatMoney(-0.4, { digits: 0 })).toBe("$0");
    expect(formatMoney(-0.6, { digits: 0 })).toBe("−$1");
  });

  it("writes currencies with the same signs", () => {
    expect(formatCurrency(-6754.1)).toBe("−$6,754.10");
    expect(formatCurrency(12)).toBe("$12.00");
    expect(formatCurrency(-0.004)).toBe("$0.00");
  });

  it("shortens large amounts", () => {
    expect(formatCompactMoney(18_940)).toBe("$18.9k");
    expect(formatCompactMoney(-2_500)).toBe("−$2.5k");
    expect(formatCompactMoney(-12)).toBe("−$12");
  });
});
