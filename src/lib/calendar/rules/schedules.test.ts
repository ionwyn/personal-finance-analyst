import { describe, expect, it } from "vitest";

import { fromISODate, isWeekend } from "@/lib/calendar/dates";
import { BOC_SCHEDULE, FIXED_SCHEDULES, FOMC_SCHEDULE, STATCAN_SCHEDULE } from "./schedules";

const dates = (schedule: typeof BOC_SCHEDULE, key: string, year: string) =>
  schedule.events
    .filter((event) => event.itemKey === key && event.date.startsWith(year))
    .map((event) => event.date.slice(5));

describe("published schedules", () => {
  it("has the Bank of Canada's announced decisions", () => {
    expect(dates(BOC_SCHEDULE, "boc-decision", "2026")).toEqual([
      "01-28",
      "03-18",
      "04-29",
      "06-10",
      "07-15",
      "09-02",
      "10-28",
      "12-09",
    ]);
    expect(dates(BOC_SCHEDULE, "boc-decision", "2027")).toEqual([
      "01-27",
      "03-03",
      "04-28",
      "06-02",
      "07-21",
      "09-08",
      "10-27",
      "12-08",
    ]);
    expect(dates(BOC_SCHEDULE, "boc-mpr", "2027")).toEqual(["01-27", "04-28", "07-21", "10-27"]);
  });

  it("has the Federal Reserve's decisions, without the meeting that decides nothing", () => {
    expect(dates(FOMC_SCHEDULE, "fomc-meeting", "2027")).toEqual([
      "01-27",
      "03-17",
      "04-28",
      "06-09",
      "07-28",
      "09-15",
      "11-17",
    ]);
  });

  it("says which Statistics Canada dates are announced and which are a guess", () => {
    const { events, confirmedThrough } = STATCAN_SCHEDULE;
    for (const event of events) {
      const known = event.date <= confirmedThrough;
      expect([event.date, event.confidence]).toEqual([
        event.date,
        known ? "scheduled" : "estimated",
      ]);
    }
    expect(dates(STATCAN_SCHEDULE, "ca-cpi", "2027").slice(0, 3)).toEqual([
      "01-18",
      "02-16",
      "03-15",
    ]);
    expect(dates(STATCAN_SCHEDULE, "ca-gdp", "2027").at(-1)).toBe("12-31");
  });

  it("never puts one on a weekend, or the same one twice", () => {
    for (const { events } of FIXED_SCHEDULES) {
      expect(events.filter((event) => isWeekend(fromISODate(event.date)))).toEqual([]);
      const keys = events.map((event) => `${event.itemKey}:${event.date}`);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });
});
