import { describe, expect, it } from "vitest";

import { finishedPeriod, periodOf, readFilters } from "@/lib/behaviour/filters";
import { hasProblem, problemsOn } from "@/lib/behaviour/friction";
import { FUNNEL_PRESETS, parseStep, readSteps, STEP_CHOICES } from "@/lib/behaviour/funnels";
import { hideSmallGroups } from "@/lib/behaviour/small-groups";
import { funnelStepSchema } from "@/lib/telemetry/contract/queries";

describe("filters", () => {
  it("falls back to real people and four weeks", () => {
    expect(readFilters({})).toEqual({ dataset: "live", days: 28 });
    expect(readFilters({ data: "sim", days: "7" })).toEqual({ dataset: "sim", days: 7 });
    expect(readFilters({ data: "bi_live", days: "9999" })).toEqual({ dataset: "live", days: 28 });
  });

  it("covers whole days", () => {
    const now = Date.parse("2026-12-25T15:30:00Z");
    expect(new Date(periodOf({ dataset: "sim", days: 7 }, now).to).toISOString()).toBe(
      "2026-12-26T00:00:00.000Z"
    );
    expect(new Date(finishedPeriod(7, now).to).toISOString()).toBe("2026-12-25T00:00:00.000Z");
  });
});

describe("funnel steps in an address", () => {
  it("knows every preset and every choice", () => {
    for (const code of [...FUNNEL_PRESETS.flatMap((preset) => preset.steps), ...STEP_CHOICES]) {
      expect(funnelStepSchema.safeParse(parseStep(code)).success, code).toBe(true);
    }
  });

  it("ignores anything else", () => {
    for (const code of ["page:/app/portfolio/SHOP.TO", "use:nope", "form:goal.paid", "x", ""]) {
      expect(parseStep(code), code).toBeNull();
    }
    expect(readSteps("use:goal.new")).toEqual(FUNNEL_PRESETS[0].steps);
    expect(readSteps("use:goal.new~nonsense~form:goal.started")).toEqual([
      "use:goal.new",
      "form:goal.started",
    ]);
  });
});

describe("hiding small groups", () => {
  it("leaves out groups of fewer than five people, but not empty ones", () => {
    const pages = [4, 5, 0].map((people) => ({ path: `/${people}`, people, views: 10 }));
    expect(hideSmallGroups("pages", pages).map((page) => page.people)).toEqual([5, 0]);
  });

  it("doesn't show minute by minute what a few people are doing", () => {
    const live = {
      processing: true,
      people: 2,
      lastHour: 4,
      minutes: [{ minute: 0, events: 12 }],
      pages: [{ path: "/app", people: 2 }],
      alerts: [],
      visits: { finished: 3, people: 3, seconds: 60, pages: 2, severalTabs: 1 },
    };
    const hidden = hideSmallGroups("live", live);
    expect(hidden).toMatchObject({ people: null, lastHour: null, minutes: [], pages: [] });
    expect(hidden.visits).toMatchObject({ finished: 0, people: null, severalTabs: 0 });
    expect(hideSmallGroups("live", { ...live, lastHour: 5 }).minutes).toEqual(live.minutes);
  });

  it("hides numbers that would give away a small remainder", () => {
    const funnel = { steps: [20, 17, 9, 2, 0], devices: [] };
    // 20 → 17 means that three left, and 9 → 2 that two stayed.
    expect(hideSmallGroups("funnel", funnel).steps).toEqual([20, null, 9, null, null]);
  });

  it("hides predictions about a few people", () => {
    const leaving = {
      learnedFrom: 900,
      weights: [1],
      test: { people: 40, left: 3, model: 0.8, guess: 0.7 },
      bands: [
        { band: 0, people: 30, expected: 0.05, left: 0 },
        { band: 3, people: 2, expected: 0.9, left: 2 },
      ],
      now: { people: 12, likely: 1 },
    };
    const hidden = hideSmallGroups("leaving", leaving);
    expect(hidden.test).toMatchObject({ people: 40, left: null });
    expect(hidden.bands).toEqual([leaving.bands[0]]);
    expect(hidden.now).toEqual({ people: 12, likely: null });

    const tool = { id: "plan" as const, people: 9, first: 7, usually: 0.2 };
    const next = {
      learnedFrom: 900,
      weights: {},
      test: null,
      tools: [tool, { ...tool, people: 3 }],
    };
    expect(hideSmallGroups("nextTool", next).tools).toEqual([{ ...tool, first: null }]);
  });

  it("hides a day, and a period, with too few people", () => {
    const period = { people: 3, returning: 1, sessions: 9, events: 90, secondsPerSession: 60 };
    const large = { ...period, people: 30, returning: 28 };
    const result = hideSmallGroups("overview", {
      current: large,
      previous: period,
      daily: [
        { day: "2026-12-24", people: 2, sessions: 4 },
        { day: "2026-12-25", people: 9, sessions: 12 },
      ],
      devices: [{ device: "tablet", people: 1, sessions: 1 }],
    });
    expect(result.current).toMatchObject({ people: 30, returning: null });
    expect(result.previous).toMatchObject({ people: null, events: 0 });
    expect(result.daily[0]).toEqual({ day: "2026-12-24", people: null, sessions: null });
    expect(result.devices).toEqual([]);
  });
});

describe("pages with a problem", () => {
  const page = (path: string, views: number, troubles = {}) => ({
    path,
    people: 50,
    views,
    rageClicks: 0,
    deadClicks: 0,
    errors: 0,
    lcp: 1_200,
    ...troubles,
  });

  it("marks a page that is much worse than the rest", () => {
    const bad = page("/app/bad", 200, { rageClicks: 16, lcp: 4_100 });
    const pages = [bad, page("/app", 2_000, { rageClicks: 8 }), page("/app/plan", 500)];
    expect(problemsOn(bad, pages)).toEqual({
      rageClicks: true,
      deadClicks: false,
      errors: false,
      slow: true,
    });
    expect(pages.slice(1).some((other) => hasProblem(other, pages))).toBe(false);
  });

  it("doesn't mark a quiet page for a click or two", () => {
    const quiet = page("/app/quiet", 3, { rageClicks: 2 });
    expect(hasProblem(quiet, [quiet, page("/app", 2_000)])).toBe(false);
  });
});
