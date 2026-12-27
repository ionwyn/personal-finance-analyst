import { describe, expect, it } from "vitest";

import { fromISODate, toISODate } from "@/lib/calendar/dates";
import {
  cycleContaining,
  cyclesBetween,
  hasPayday,
  paydaysBetween,
  type PayRule,
  payRuleFrom,
  payRuleKey,
} from "@/lib/cycles/pay-rule";

const day = fromISODate;
const paydays = (rule: PayRule, from: string, to: string) =>
  paydaysBetween(rule, day(from), day(to)).map(toISODate);
const cycle = (rule: PayRule, date: string) => {
  const { startDate, endDate } = cycleContaining(rule, day(date));
  return [toISODate(startDate), toISODate(endDate)];
};
const settings = {
  payFrequency: "biweekly",
  lastPaycheckDate: null as Date | null,
  payDays: [] as number[],
  payWeekendRule: "before",
};

describe("paydays", () => {
  it("steps from a known payday, both ways", () => {
    const rule: PayRule = { frequency: "biweekly", anchor: day("2026-06-05") };
    expect(paydays(rule, "2026-05-22", "2026-07-03")).toEqual([
      "2026-05-22",
      "2026-06-05",
      "2026-06-19",
      "2026-07-03",
    ]);
    expect(paydays({ ...rule, frequency: "weekly" }, "2026-05-24", "2026-06-06")).toEqual([
      "2026-05-29",
      "2026-06-05",
    ]);
  });

  it("moves a weekend payday the way the employer does", () => {
    // August 15 2026 is a Saturday, and January 31 2027 a Sunday.
    const days = [15, 31];
    const at = (weekend: "before" | "after" | "none", from: string, to: string) =>
      paydays({ frequency: "semimonthly", days, weekend }, from, to);
    expect(at("before", "2026-08-01", "2026-08-31")).toEqual(["2026-08-14", "2026-08-31"]);
    expect(at("after", "2026-08-01", "2026-08-31")).toEqual(["2026-08-17", "2026-08-31"]);
    expect(at("none", "2026-08-01", "2026-08-31")).toEqual(["2026-08-15", "2026-08-31"]);
    expect(at("before", "2027-01-25", "2027-02-05")).toEqual(["2027-01-29"]);
    expect(at("after", "2027-01-25", "2027-02-05")).toEqual(["2027-02-01"]);
  });

  it("treats 31 as the last day of every month", () => {
    const rule: PayRule = { frequency: "monthly", days: [31], weekend: "none" };
    expect(paydays(rule, "2028-01-01", "2028-04-30")).toEqual([
      "2028-01-31",
      "2028-02-29",
      "2028-03-31",
      "2028-04-30",
    ]);
  });

  it("finds a payday that a weekend pushed into the month before", () => {
    // March 1 2026 is a Sunday.
    const rule: PayRule = { frequency: "monthly", days: [1], weekend: "before" };
    expect(paydays(rule, "2026-02-01", "2026-02-28")).toEqual(["2026-02-27"]);
  });
});

describe("pay cycles", () => {
  it("run from one payday to the day before the next", () => {
    const rule: PayRule = { frequency: "semimonthly", days: [15, 31], weekend: "before" };
    expect(cycle(rule, "2026-08-14")).toEqual(["2026-08-14", "2026-08-30"]);
    expect(cycle(rule, "2026-08-13")).toEqual(["2026-07-31", "2026-08-13"]);
    expect(cycle({ frequency: "weekly", anchor: day("2026-05-01") }, "2026-04-25")).toEqual([
      "2026-04-24",
      "2026-04-30",
    ]);
  });

  it("cover ten years without a gap or an overlap, whatever the schedule", () => {
    const rules: PayRule[] = [
      { frequency: "weekly", anchor: day("2026-05-01") },
      { frequency: "biweekly", anchor: day("2026-05-01") },
    ];
    for (const weekend of ["before", "after", "none"] as const) {
      for (const d of [1, 2, 15, 28, 29, 30, 31]) {
        rules.push({ frequency: "monthly", days: [d], weekend });
      }
      for (const days of [
        [1, 15],
        [15, 31],
        [1, 2],
        [30, 31],
        [14, 29],
      ]) {
        rules.push({ frequency: "semimonthly", days, weekend });
      }
    }
    for (const rule of rules) {
      const cycles = cyclesBetween(rule, day("2020-01-01"), day("2029-12-31"));
      expect(cycles[0].startDate <= day("2020-01-01")).toBe(true);
      expect(cycles[cycles.length - 1].endDate >= day("2029-12-31")).toBe(true);
      cycles.forEach((c, i) => {
        expect(c.endDate >= c.startDate).toBe(true);
        if (i > 0) {
          expect(c.startDate.getTime()).toBe(cycles[i - 1].endDate.getTime() + 86_400_000);
        }
        expect(cycleContaining(rule, c.endDate)).toEqual(c);
      });
    }
  });
});

describe("reading the settings", () => {
  it("knows a payday from a guess", () => {
    expect(hasPayday(null)).toBe(false);
    expect(hasPayday(settings)).toBe(false);
    expect(hasPayday({ ...settings, lastPaycheckDate: day("2026-05-01") })).toBe(true);
    expect(hasPayday({ ...settings, payFrequency: "monthly" })).toBe(false);
    expect(hasPayday({ ...settings, payFrequency: "monthly", payDays: [15] })).toBe(true);
  });

  it("gives the same key only to rules with the same paydays", () => {
    const key = (change: Partial<typeof settings>) =>
      payRuleKey(payRuleFrom({ ...settings, ...change }));
    const biweekly = (iso: string) => key({ lastPaycheckDate: day(iso) });
    expect(biweekly("2026-05-15")).toBe(biweekly("2026-05-01"));
    expect(biweekly("1969-12-19")).toBe(biweekly("1970-01-02"));
    expect(biweekly("2026-05-08")).not.toBe(biweekly("2026-05-01"));
    const twice = { payFrequency: "semimonthly", payDays: [31, 15] };
    expect(key(twice)).toBe(key({ ...twice, payDays: [15, 31] }));
    expect(key(twice)).not.toBe(key({ ...twice, payWeekendRule: "after" }));
  });
});
