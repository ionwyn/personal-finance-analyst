import { afterEach, describe, expect, it, vi } from "vitest";

import {
  appTimeZone,
  appToday,
  daysInUtcMonth,
  startOfUtcMonth,
  trailingMonthKeys,
  utcMonthKey,
} from "@/lib/app-day";

afterEach(() => vi.unstubAllEnvs());

describe("app calendar day", () => {
  it("uses the user's day, not UTC's, for an evening on the last of the month", () => {
    // 9:30pm on Nov 30 in Vancouver is already Dec 1 in UTC.
    const evening = new Date("2026-12-01T05:30:00Z");
    expect(appToday(evening, "America/Vancouver").toISOString()).toBe("2026-11-30T00:00:00.000Z");
    expect(appToday(evening, "UTC").toISOString()).toBe("2026-12-01T00:00:00.000Z");
  });

  it("puts a transaction dated the 1st in its own month", () => {
    const rent = new Date("2026-12-01T00:00:00Z");
    expect(utcMonthKey(rent)).toBe("2026-12");
    const monthStart = startOfUtcMonth(
      appToday(new Date("2026-12-22T20:00:00Z"), "America/Vancouver")
    );
    expect(rent >= monthStart).toBe(true);
  });

  it("lists trailing months across a year boundary", () => {
    expect(trailingMonthKeys(new Date("2027-02-28T00:00:00Z"), 4)).toEqual([
      "2026-11",
      "2026-12",
      "2027-01",
      "2027-02",
    ]);
    expect(daysInUtcMonth(new Date("2028-02-10T00:00:00Z"))).toBe(29);
  });

  it("ignores an invalid APP_TIMEZONE instead of throwing", () => {
    vi.stubEnv("APP_TIMEZONE", "Mars/Olympus");
    expect(appTimeZone()).toBeUndefined();
    vi.stubEnv("APP_TIMEZONE", "America/Toronto");
    expect(appTimeZone()).toBe("America/Toronto");
  });
});
