import { describe, expect, it } from "vitest";

import * as recount from "../../../services/telemetry/src/e2e/recount";
import { simulate } from "../../../services/telemetry/src/simulator/simulate";
import type { ExperimentResult } from "@/lib/behaviour/experiments";
import { parseStep } from "@/lib/behaviour/funnels";
import { type Evidence, findSuggestions, formSteps } from "@/lib/behaviour/suggestions";
import { DAY_MS } from "@/lib/telemetry/contract/events";
import {
  EXPERIMENT_IDS,
  type ExperimentId,
  SIMULATED_RUN,
} from "@/lib/telemetry/contract/experiments";
import type { PlatformEvent } from "@/lib/telemetry/contract/schema";

const END = Date.UTC(2026, 11, 1);

/** What the event platform would answer about these events. */
function evidence(events: PlatformEvent[], days = 28): Evidence {
  const period = { days, to: END };
  const steps = formSteps("goal").map((code) => parseStep(code)!);
  return {
    friction: { pages: recount.friction(events, period), forms: [] },
    forms: [{ form: "goal", funnel: recount.funnel(events, period, steps, 24) }],
    experiments: EXPERIMENT_IDS.map((id) => ({
      id,
      state: null,
      data: recount.experiment(events, {
        experiment: id,
        run: SIMULATED_RUN,
        from: 1,
        to: END,
        now: END,
      }),
    })),
  };
}

const world = (seed: number, people = 3_000, days = 84) => [
  ...simulate({ seed, people, days, end: END }),
];

describe("what to fix next", () => {
  // Works through 3,000 people. A busy machine needs more than the usual five seconds.
  it("finds what was planted in the made-up world, and nothing else", { timeout: 30_000 }, () => {
    const suggestions = findSuggestions(evidence(world(1).flatMap((day) => day.events)));
    expect(suggestions.map((suggestion) => suggestion.key).sort()).toEqual([
      "clicks:/app/supply-chain/path",
      "experiment:goal-ideas:better",
      "experiment:tool-tip:better",
      "phone:goal",
      "slow:/app/portfolio/[id]",
    ]);
    const people = suggestions.map((suggestion) => suggestion.people ?? -1);
    expect(people).toEqual([...people].sort((a, b) => b - a));
    expect(Math.min(...people)).toBeGreaterThan(0);
  });

  it("keeps quiet about a handful of people", () => {
    const events = world(2, 6, 28).flatMap((day) => day.events);
    const found = findSuggestions(evidence(events)).map((suggestion) => suggestion.key);
    // A page can be slow for six people as well.
    expect(found.filter((key) => !key.startsWith("slow:"))).toEqual([]);
  });
});

describe("experiments that need a decision", () => {
  const variant = (people: number, reached: number, errors = 0) => ({
    people,
    judged: people,
    reached,
    errors,
    slow: 0,
  });
  const result = (
    usual: ReturnType<typeof variant>,
    next: ReturnType<typeof variant>,
    { id = "goal-ideas" as ExperimentId, status = "RUNNING" as "RUNNING" | "ON" } = {}
  ): ExperimentResult => ({
    id,
    state: {
      status,
      run: 1,
      share: 100,
      startedAt: new Date(END - 30 * DAY_MS),
      endedAt: null,
      changedBy: "",
    },
    data: { variants: { usual, new: next }, mixed: 0 },
  });
  const titles = (...experiments: ExperimentResult[]) =>
    findSuggestions({ friction: { pages: [], forms: [] }, forms: [], experiments }).map(
      ({ title, people }) => [title, people]
    );

  it("says what to do with each result", () => {
    const usual = variant(1_000, 500);
    const name = "“Ideas for a savings goal”";
    expect(titles(result(usual, variant(1_000, 650)))).toEqual([
      [`Give everyone the new version of ${name}`, 300],
    ]);
    expect(titles(result(usual, variant(1_000, 400)))).toEqual([[`Stop ${name}`, 200]]);
    expect(titles(result(usual, variant(1_000, 650, 90)))).toEqual([
      [`Check ${name} for errors and slow pages`, 180],
    ]);
    expect(titles(result(usual, variant(1_000, 505)))).toEqual([[`End ${name}`, null]]);
    expect(titles(result(usual, variant(1_400, 700)))).toEqual([
      [`Check how ${name} picks people`, null],
    ]);
  });

  it("leaves alone what is too early, already decided, or changes nothing", () => {
    const [usual, better] = [variant(1_000, 300), variant(1_000, 400)];
    expect(titles(result(variant(20, 5), variant(20, 15)))).toEqual([]);
    expect(titles(result(usual, better, { status: "ON" }))).toEqual([]);
    expect(titles(result(usual, better, { id: "same-twice" }))).toEqual([]);
  });
});
