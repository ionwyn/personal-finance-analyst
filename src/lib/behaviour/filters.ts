import { DAY_MS } from "@/lib/telemetry/contract/events";
import type { Dataset } from "@/lib/telemetry/contract/queries";

// ─── What every dashboard is filtered by ────────────────────────────────────
// Kept in the address, so a view can be bookmarked or sent to a teammate.

export const PERIODS = [7, 28, 84] as const;
export type PeriodDays = (typeof PERIODS)[number];

export type Filters = { dataset: Dataset; days: PeriodDays };
export type SearchParams = Record<string, string | string[] | undefined>;

export function readFilters(params: SearchParams): Filters {
  const days = PERIODS.find((period) => String(period) === params.days);
  return { dataset: params.data === "sim" ? "sim" : "live", days: days ?? 28 };
}

/** Whole days in UTC, today included. */
export const periodOf = ({ days }: Filters, now = Date.now()) => ({
  days,
  to: (Math.floor(now / DAY_MS) + 1) * DAY_MS,
});

/** Whole days in UTC that are over. */
export const finishedPeriod = (days: number, now = Date.now()) => ({
  days,
  to: Math.floor(now / DAY_MS) * DAY_MS,
});

/** For questions about the platform itself, which count to the second. */
export const untilNow = () => ({ to: Date.now() });
