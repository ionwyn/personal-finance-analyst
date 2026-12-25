import type { QueryResults } from "@/lib/telemetry/contract/queries";

type Page = QueryResults["friction"]["pages"][number];
type Trouble = "rageClicks" | "deadClicks" | "errors";

/** Google calls a page slow when its main content takes longer than this, in milliseconds. */
export const SLOW_MS = 2_500;

const MIN_TIMES = 5;
const TIMES_WORSE = 3;

/**
 * True when something happens on this page far more often than on all the others
 * together. Needs a few occurrences, or one unlucky click would mark a quiet page.
 */
export function standsOut(page: Page, pages: Page[], trouble: Trouble) {
  if (page[trouble] < MIN_TIMES || page.views === 0) return false;
  const others = pages.filter((other) => other !== page);
  const views = others.reduce((sum, other) => sum + other.views, 0);
  const times = others.reduce((sum, other) => sum + other[trouble], 0);
  // Pretending there was one more keeps a spotless app from making everything stand out.
  return page[trouble] / page.views > (TIMES_WORSE * (times + 1)) / (views + 1);
}

export function problemsOn(page: Page, pages: Page[]) {
  return {
    rageClicks: standsOut(page, pages, "rageClicks"),
    deadClicks: standsOut(page, pages, "deadClicks"),
    errors: standsOut(page, pages, "errors"),
    slow: page.lcp !== null && page.lcp > SLOW_MS,
  };
}

export const hasProblem = (page: Page, pages: Page[]) =>
  Object.values(problemsOn(page, pages)).some(Boolean);
