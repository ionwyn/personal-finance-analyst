import { describe, expect, it } from "vitest";

import { samePartOfLastMonth } from "./dashboard-helpers";

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe("samePartOfLastMonth", () => {
  it.each([
    ["2026-12-27", "2026-11-01", "2026-11-27", "Nov 1–27"],
    ["2026-01-09", "2025-12-01", "2025-12-09", "Dec 1–9"],
    ["2026-05-01", "2026-04-01", "2026-04-01", "Apr 1"],
    // Last month had no 31st: it's compared up to the day it had.
    ["2026-03-31", "2026-02-01", "2026-02-28", "Feb 1–28"],
  ])("compares %s with the same days a month earlier", (today, start, end, label) => {
    expect(samePartOfLastMonth(day(today))).toEqual({ start: day(start), end: day(end), label });
  });
});
