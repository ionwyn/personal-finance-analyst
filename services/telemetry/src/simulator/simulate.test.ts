import { platformEventSchema } from "@contract/schema";
import { type ExperimentId, SIMULATED_RUN, type Variant } from "@contract/experiments";
import { describe, expect, it } from "vitest";

import { experiment } from "../e2e/recount";
import { DAY, simulate } from "./simulate";
import { GOAL_FUNNEL, GOAL_IDEAS_SAVE_MORE, PERSONAS, TIP_OPENS } from "./world";

const options = { seed: 1, people: 1_500, days: 56, end: Date.UTC(2026, 11, 1) };

function run(changes: Partial<typeof options> = {}) {
  const days = [...simulate({ ...options, ...changes })];
  return { days, people: days[0].people, events: days.flatMap((day) => day.events) };
}
const world = run();

describe("simulator", () => {
  it("only makes events the app could have sent", () => {
    const step = Math.ceil(world.events.length / 5_000);
    const sample = world.events.filter((_, index) => index % step === 0);
    expect(sample.filter((event) => !platformEventSchema.safeParse(event).success)).toEqual([]);
    expect(new Set(world.events.map((event) => event.id)).size).toBe(world.events.length);
  });

  it("does the same again for the same seed, and something else for another", () => {
    const small = { people: 40, days: 14 };
    expect(run(small).events).toEqual(run(small).events);
    expect(run(small).events).not.toEqual(run({ ...small, seed: 2 }).events);
  });

  it("gives out each day's events in order", () => {
    for (const { events } of world.days) {
      expect(events.every((event, i) => i === 0 || events[i - 1].at <= event.at)).toBe(true);
    }
  });

  it("leaves out the future", () => {
    const until = options.end - DAY / 2;
    const events = [...simulate({ ...options, people: 50, until })].flatMap((day) => day.events);
    expect(Math.max(...events.map((event) => event.at))).toBeLessThanOrEqual(until);
  });

  it("really contains the planted funnel", () => {
    const people = (match: (event: (typeof world.events)[number]) => boolean) =>
      new Set(world.events.filter(match).map((event) => event.actor)).size;
    const step = (name: string) =>
      people((event) => event.name === "form_step" && event.props.step === name);
    const saw = people((event) => event.name === "page_view" && event.path === "/app/budgets");
    const opened = people((event) => event.props.feature === "goal.new");

    expect(opened / saw).toBeCloseTo(GOAL_FUNNEL.opens, 1);
    expect(step("started") / opened).toBeCloseTo(GOAL_FUNNEL.starts, 1);
    expect(step("submitted") / step("started")).toBeGreaterThan(GOAL_FUNNEL.saves.phone);
    expect(step("submitted") / step("started")).toBeLessThan(GOAL_FUNNEL.saves.desktop);
  });

  it("loses each kind of person at about the planted rate", () => {
    const joinedEarly = (id: string) =>
      world.people.filter((person) => person.persona === id && person.joined < 7);
    for (const [id, { leavesPerWeek }] of Object.entries(PERSONAS)) {
      const early = joinedEarly(id);
      const stayed = early.filter((person) => person.left === null).length / early.length;
      // Seven chances to leave. Savers leave half as often, so a few more stay.
      expect(stayed).toBeGreaterThan((1 - leavesPerWeek) ** 7 - 0.15);
      expect(stayed).toBeLessThan((1 - leavesPerWeek / 2) ** 7 + 0.15);
    }
  });

  it("contains the planted effect of each experiment, and none where nothing changes", () => {
    const effect = (id: ExperimentId) => {
      const period = { run: SIMULATED_RUN, from: 1, to: options.end, now: options.end };
      const { variants, mixed } = experiment(world.events, { ...period, experiment: id });
      expect(mixed).toBe(0);
      const share = (name: Variant) =>
        Number(variants[name].reached) / Number(variants[name].judged);
      return share("new") - share("usual");
    };
    // Not everyone who sees the form begins to fill it in.
    const ideas = GOAL_IDEAS_SAVE_MORE * GOAL_FUNNEL.starts;
    expect(Math.abs(effect("goal-ideas") - ideas)).toBeLessThan(0.1);
    // Some would have found something new that week without the tip.
    expect(effect("tool-tip")).toBeGreaterThan(TIP_OPENS * 0.3);
    expect(effect("tool-tip")).toBeLessThan(TIP_OPENS * 1.3);
    expect(Math.abs(effect("same-twice"))).toBeLessThan(0.06);
  });
});
