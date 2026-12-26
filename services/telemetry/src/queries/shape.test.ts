import { describe, expect, it } from "vitest";

import { fillDays, fillMinutes, groupAlerts, reachedSteps, retentionTable } from "./shape";

const at = (text: string) => Date.parse(text);

it("shows quiet days as zero", () => {
  const range = { from: at("2026-12-01T00:00:00Z"), to: at("2026-12-04T00:00:00Z") };
  expect(fillDays([{ day: "2026-12-02", people: 3 }], range, { people: 0 })).toEqual([
    { day: "2026-12-01", people: 0 },
    { day: "2026-12-02", people: 3 },
    { day: "2026-12-03", people: 0 },
  ]);
});

it("counts someone who got to the end in every step before it", () => {
  const rows = [
    { device: "phone" as const, reached: 1, people: 5 },
    { device: "desktop" as const, reached: 3, people: 2 },
    { device: "phone" as const, reached: 2, people: 1 },
  ];
  expect(reachedSteps(rows, 3)).toEqual({
    steps: [8, 3, 2],
    devices: [
      { device: "phone", steps: [6, 1, 0] },
      { device: "desktop", steps: [2, 2, 2] },
    ],
  });
  expect(reachedSteps([], 2)).toEqual({ steps: [0, 0], devices: [] });
});

describe("retention", () => {
  it("counts a week only for people who have had all of it", () => {
    // Monday and Sunday of one week, looked at 15 days after that Monday.
    const joined = [
      { first: "2026-12-07", people: 10 },
      { first: "2026-12-13", people: 4 },
    ];
    const returned = [
      { cohort: "2026-12-07", week: 0, people: 14 },
      { cohort: "2026-12-07", week: 1, people: 6 },
    ];
    expect(retentionTable(joined, returned, at("2026-12-22T12:00:00Z"))).toEqual([
      {
        week: "2026-12-07",
        people: 14,
        weeks: [
          { week: 0, eligible: 14, returned: 14 },
          { week: 1, eligible: 10, returned: 6 },
        ],
      },
    ]);
  });
});

describe("alerts", () => {
  const MINUTE = 60_000;
  const minute = (n: number, times: number, path = "/app/plan") => ({
    minute: n * MINUTE,
    kind: "error" as const,
    path,
    times,
    usual: 1,
    people: times,
  });

  it("joins the minutes of one incident and keeps its worst moment", () => {
    const found = groupAlerts([minute(12, 9), minute(10, 5), minute(11, 14), minute(16, 6)]);
    expect(found).toEqual([
      expect.objectContaining({ from: 10 * MINUTE, to: 16 * MINUTE, times: 14, people: 14 }),
    ]);
  });

  it("keeps pages and later incidents apart, newest first", () => {
    const found = groupAlerts([minute(10, 5), minute(11, 5, "/app"), minute(30, 8)]);
    expect(found.map(({ path, from }) => [path, from / MINUTE])).toEqual([
      ["/app/plan", 30],
      ["/app", 11],
      ["/app/plan", 10],
    ]);
  });
});

it("shows quiet minutes as zero", () => {
  const to = Date.parse("2026-12-25T12:00:30Z");
  const now = Date.parse("2026-12-25T12:00:00Z");
  const minutes = fillMinutes([{ minute: now - 60_000, events: 7 }], to);
  expect(minutes).toHaveLength(60);
  expect(minutes.slice(-3).map((row) => row.events)).toEqual([0, 7, 0]);
  expect(minutes[59].minute).toBe(now);
});
