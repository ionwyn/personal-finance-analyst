import type { QueryResults } from "./queries";

// ─── Predictions ────────────────────────────────────────────────────────────
// Both models look at the past from a given day and learn what happened in the two weeks
// after it. They learn from older days and are tested on the most recent two weeks,
// which they haven't seen. A model that can't beat a simple guess there isn't used.

/** How far ahead they look, in days. */
export const PREDICT_DAYS = 14;

/**
 * The days to look back from, in weeks before the most recent one that can be checked.
 * Week 1 is left out: its two weeks overlap with the test.
 */
export const LEARN_WEEKS = [2, 3, 4, 5, 6, 7, 8, 9, 10];
export const TEST_WEEK = 0;
/** Today, for which nobody knows the answer yet. */
export const NOW_WEEK = -2;

/** What the model for leaving looks at, in this order, each from about 0 to 1. */
export const LEAVING_INPUTS = {
  quiet: "Days since their last visit",
  pace: "How often they come",
  missed: "Visits missed, going by how often they come",
  known: "How long they’ve been here",
  goal: "Saved a savings goal",
  trouble: "Errors and clicks that did nothing",
} as const;
export type LeavingInput = keyof typeof LEAVING_INPUTS;

/** Fewer than this to learn from, or to test on, and there is no model. */
export const ENOUGH = { learn: 300, positives: 20, test: 100 };

/** From this chance on, someone counts as likely to leave. */
export const LIKELY = 0.5;
/** Where one group of chances ends and the next begins. */
export const CHANCE_BANDS = [0, 0.1, 0.25, LIKELY, 1];

/**
 * Whether the model picks better tools than simply suggesting the most popular one.
 * Only people for whom exactly one of the two was right say anything about that, and it
 * has to be more than luck (McNemar's test, 95%).
 */
export function beatsPopular(test: QueryResults["nextTool"]["test"]) {
  if (!test || test.people === null || test.people < ENOUGH.test) return false;
  const { onlyModel, onlyPopular } = test;
  if (onlyModel === null || onlyPopular === null) return false;
  return onlyModel - onlyPopular > 1.96 * Math.sqrt(onlyModel + onlyPopular);
}
