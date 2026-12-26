import type { Experiment } from "@/lib/telemetry/contract/experiments";
import type { QueryResults } from "@/lib/telemetry/contract/queries";

import { difference, type Difference, evenSplitChance, peopleNeeded, Z_SAFETY } from "./stats";

type Results = QueryResults["experiment"];

export type Verdict =
  /** Numbers are hidden from this reader, because so few people are in it. */
  | "hidden"
  /** The groups aren't the same size, so something is wrong with the experiment. */
  | "uneven"
  /** Not enough people yet. Looking now and stopping when it looks good finds "winners" that aren't. */
  | "early"
  /** The goal may be reached more often, but errors or slow pages are as well. */
  | "harmful"
  | "better"
  | "worse"
  | "same";

export type Judgement = {
  verdict: Verdict;
  goal: Difference | null;
  errors: Difference | null;
  slow: Difference | null;
  /** In each group. */
  needed: number;
};

/** Less likely than this by chance, and the split is called uneven. */
const UNEVEN_BELOW = 0.001;

export function judge(
  { usually, worthwhile }: Pick<Experiment, "usually" | "worthwhile">,
  { usual, new: next }: Results["variants"]
): Judgement {
  const needed = peopleNeeded(usually, worthwhile);
  const compare = (what: "reached" | "errors" | "slow", z?: number) => {
    const [a, b] = [usual[what], next[what]];
    if (a === null || b === null || usual.judged === null || next.judged === null) return null;
    return difference({ of: usual.judged, reached: a }, { of: next.judged, reached: b }, z);
  };
  const result = {
    goal: compare("reached"),
    errors: compare("errors", Z_SAFETY),
    slow: compare("slow", Z_SAFETY),
    needed,
  };
  const verdict = (): Verdict => {
    if (usual.people === null || next.people === null) return "hidden";
    if (evenSplitChance(usual.people, next.people) < UNEVEN_BELOW) return "uneven";
    if (usual.judged === null || next.judged === null) return "hidden";
    if (Math.min(usual.judged, next.judged) < needed) return "early";
    if (!result.goal) return "hidden";
    // For these two, more is worse.
    if ([result.errors, result.slow].some((guard) => guard && guard.low > 0)) return "harmful";
    if (result.goal.low > 0) return "better";
    return result.goal.high < 0 ? "worse" : "same";
  };
  return { verdict: verdict(), ...result };
}

/** Weeks until there are enough people, at the pace so far. Null when nobody has come. */
export function weeksLeft(
  { usual, new: next }: Results["variants"],
  needed: number,
  daysRunning: number
) {
  const people = Math.min(usual.people ?? 0, next.people ?? 0);
  if (people === 0 || daysRunning < 1) return null;
  const missing = Math.max(0, needed - people);
  // Whoever comes last still has to be watched for a week.
  return Math.ceil(missing / (people / daysRunning) / 7) + 1;
}
