import { describe, expect, it } from "vitest";

import { fromISODate, WEEKDAYS } from "@/lib/calendar/dates";

import { buildWeeks } from "./shared";

describe("buildWeeks", () => {
  it.each(["2026-02", "2026-12", "2027-05"])("puts %s under the right names", (month) => {
    const weeks = buildWeeks(month);
    expect(WEEKDAYS[0]).toBe("Sun");
    for (const week of weeks) {
      expect(week.map((day) => fromISODate(day.iso).getUTCDay())).toEqual([0, 1, 2, 3, 4, 5, 6]);
    }
    expect(weeks[0]?.map((day) => day.iso)).toContain(`${month}-01`);
  });
});
