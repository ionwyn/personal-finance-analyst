import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { assignVariant } from "@/lib/telemetry/contract/assign";
import { EXPERIMENT_IDS, EXPERIMENTS } from "@/lib/telemetry/contract/experiments";

import { createRandom } from "../../../services/telemetry/src/simulator/random";
import { assign } from "./experiments";
import { difference, evenSplitChance, peopleNeeded } from "./stats";
import { judge, weeksLeft } from "./verdict";

const actors = Array.from({ length: 20_000 }, () => randomUUID());

describe("who gets which version", () => {
  it("never changes for the same person and run", () => {
    for (const actor of actors.slice(0, 200)) {
      const first = assignVariant(actor, "goal-ideas", 3);
      expect(assignVariant(actor, "goal-ideas", 3)).toBe(first);
    }
  });

  it("splits people in half, whatever share takes part", () => {
    for (const share of [10, 100]) {
      const variants = actors.map((actor) => assignVariant(actor, "goal-ideas", 1, share));
      const part = variants.filter((variant) => variant !== null);
      expect(part.length / actors.length).toBeCloseTo(share / 100, 1);
      const next = part.filter((variant) => variant === "new").length;
      expect(evenSplitChance(part.length - next, next)).toBeGreaterThan(1e-6);
    }
  });

  it("has nothing to do with the version in another run or experiment", () => {
    const both = (other: (actor: string) => string | null) =>
      actors.filter(
        (actor) => assignVariant(actor, "goal-ideas", 1) === "new" && other(actor) === "new"
      ).length / actors.length;
    expect(both((actor) => assignVariant(actor, "goal-ideas", 2))).toBeCloseTo(0.25, 1);
    expect(both((actor) => assignVariant(actor, "same-twice", 1))).toBeCloseTo(0.25, 1);
  });

  it("keeps people who didn't agree to tracking out of it", () => {
    const running = [{ id: "goal-ideas", status: "RUNNING" as const, run: 2, share: 100 }];
    expect(assign(running, null)).toEqual({});
    expect(assign(running, actors[0])["goal-ideas"]).toMatchObject({ run: 2 });
  });

  it("gives everyone a finished new version, without recording it", () => {
    const experiments = [
      { id: "goal-ideas", status: "ON" as const, run: 2, share: 10 },
      { id: "same-twice", status: "OFF" as const, run: 1, share: 100 },
      { id: "removed-long-ago", status: "ON" as const, run: 1, share: 100 },
    ];
    expect(assign(experiments, null)).toEqual({ "goal-ideas": { variant: "new", run: null } });
  });
});

describe("statistics", () => {
  it("agrees with published examples", () => {
    // Newcombe (1998), method 10, example (a): 56/70 against 48/80.
    const diff = difference({ of: 80, reached: 48 }, { of: 70, reached: 56 })!;
    expect(diff.by).toBeCloseTo(0.2, 4);
    expect(diff.low).toBeCloseTo(0.0524, 3);
    expect(diff.high).toBeCloseTo(0.3339, 3);
    // Textbook size for finding 50% → 60% with 80% power.
    expect(peopleNeeded(0.5, 0.1)).toBe(388);
    // 1.96 standard deviations from an even split.
    expect(evenSplitChance(5_098, 4_902)).toBeCloseTo(0.05, 2);
  });

  it("copes with nobody, and with everybody", () => {
    expect(difference({ of: 0, reached: 0 }, { of: 5, reached: 2 })).toBeNull();
    const diff = difference({ of: 10, reached: 0 }, { of: 10, reached: 10 })!;
    expect(diff.low).toBeGreaterThan(0.5);
    expect(diff.high).toBeLessThanOrEqual(1);
  });

  it("asks for a sensible number of people in every experiment", () => {
    for (const id of EXPERIMENT_IDS) {
      const { usually, worthwhile } = EXPERIMENTS[id];
      expect(peopleNeeded(usually, worthwhile)).toBeLessThan(2_000);
    }
  });
});

describe("verdicts", () => {
  const plan = { usually: 0.5, worthwhile: 0.1 };
  const group = (people: number, reached: number, more = {}) => ({
    people,
    judged: people,
    reached,
    errors: 10,
    slow: 20,
    ...more,
  });
  const verdict = (usual: ReturnType<typeof group>, next: ReturnType<typeof group>) =>
    judge(plan, { usual, new: next }).verdict;

  it("says what happened once there are enough people", () => {
    expect(verdict(group(400, 200), group(400, 260))).toBe("better");
    expect(verdict(group(400, 200), group(400, 140))).toBe("worse");
    expect(verdict(group(400, 200), group(400, 206))).toBe("same");
  });

  it("doesn't call a winner early, however good it looks", () => {
    expect(verdict(group(100, 20), group(100, 90))).toBe("early");
    // Many came, but few of them a week ago.
    expect(verdict(group(900, 40, { judged: 80 }), group(900, 70, { judged: 80 }))).toBe("early");
  });

  it("rarely sees something in an experiment that changes nothing", () => {
    const random = createRandom(11);
    const draw = (chance: number) =>
      Array.from({ length: 400 }).filter(() => random.chance(chance)).length;
    const wrong = Array.from({ length: 1_000 }, () => {
      const [usual, next] = [0, 1].map(() =>
        group(400, draw(0.5), { errors: draw(0.06), slow: draw(0.4) })
      );
      return verdict(usual, next);
    }).filter((result) => result !== "same").length;
    // 5% for the goal, and up to 2.5% for the two safety checks together.
    expect(wrong / 1_000).toBeGreaterThan(0.03);
    expect(wrong / 1_000).toBeLessThan(0.1);
  });

  it("puts a broken split and new trouble before a good result", () => {
    expect(verdict(group(600, 200), group(400, 300))).toBe("uneven");
    expect(verdict(group(400, 200), group(400, 300, { errors: 60 }))).toBe("harmful");
  });

  it("says nothing when the numbers are hidden", () => {
    const hidden = { people: null, judged: null, reached: null, errors: null, slow: null };
    expect(judge(plan, { usual: hidden, new: hidden })).toMatchObject({
      verdict: "hidden",
      goal: null,
    });
  });

  it("estimates how long is left", () => {
    // 10 people a week in each group, 90 to go, and a week to watch the last ones.
    const variants = { usual: group(10, 5), new: group(12, 5) };
    expect(weeksLeft(variants, 100, 7)).toBe(10);
    expect(weeksLeft({ usual: group(0, 0), new: group(3, 0) }, 100, 7)).toBeNull();
  });
});
