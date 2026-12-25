import { z } from "zod";

import { DAY_MS, type Device, type UsageEventName } from "./events";

// ─── Questions the dashboards may ask the event platform ────────────────────
// A fixed list, answered by services/telemetry/src/queries. The app sends a name and
// a few values, never SQL.

/** Real people, or the simulator's made-up ones. */
export const DATASETS = ["live", "sim"] as const;
export type Dataset = (typeof DATASETS)[number];

/** `to` is the end of the period, in milliseconds. */
const period = z.object({
  days: z.int().min(1).max(180),
  to: z.int().positive(),
});

const short = z.string().max(80).default("");

/** One step of a funnel. Empty fields match anything. */
export const funnelStepSchema = z.object({
  name: z.string().min(1).max(40),
  target: short,
  detail: short,
  path: short,
});
export type FunnelStep = z.infer<typeof funnelStepSchema>;
export const MAX_FUNNEL_STEPS = 6;

export const QUERY_PARAMS = {
  overview: period,
  features: period,
  friction: period,
  pages: period,
  journeys: period.extend({ path: z.string().min(1).max(200) }),
  retention: period,
  funnel: period.extend({
    steps: z.array(funnelStepSchema).min(2).max(MAX_FUNNEL_STEPS),
    /** Everything has to happen within this long after the first step. */
    withinHours: z
      .int()
      .min(1)
      .max(24 * 30),
  }),
  pipeline: z.object({ to: z.int().positive() }),
} as const;

export type QueryName = keyof typeof QUERY_PARAMS;
export type QueryParams<N extends QueryName> = z.input<(typeof QUERY_PARAMS)[N]>;

export const querySchema = z.object({
  name: z.enum(Object.keys(QUERY_PARAMS) as [QueryName, ...QueryName[]]),
  dataset: z.enum(DATASETS),
  params: z.unknown(),
});

/**
 * How many people. The platform always sends a number. The app replaces small ones with
 * null before showing them to someone who may not see them.
 */
export type People = number | null;

export type PeriodTotals = {
  people: People;
  sessions: number;
  events: number;
  /** People who were already seen before this period began. */
  returning: People;
  /** Middle value of active seconds per visit. */
  secondsPerSession: number;
};

export type QueryResults = {
  overview: {
    current: PeriodTotals;
    previous: PeriodTotals;
    /** Every day of the period, quiet ones included. */
    daily: { day: string; people: People; sessions: number | null }[];
    devices: { device: Device; people: People; sessions: number }[];
  };
  features: {
    /** Everyone seen in the period, whatever they used. */
    people: People;
    items: {
      kind: "feature" | "widget";
      id: string;
      people: People;
      uses: number;
      /** People who came back to it on another day. */
      repeat: People;
      previousPeople: People;
    }[];
  };
  friction: {
    pages: {
      path: string;
      people: People;
      views: number;
      rageClicks: number;
      deadClicks: number;
      errors: number;
      /** 75th percentile of the time to show the main content. Null without readings. */
      lcp: number | null;
    }[];
    forms: { form: string; people: People; started: number; submitted: number }[];
  };
  pages: { path: string; people: People; views: number }[];
  journeys: {
    /** An empty path is the start or the end of a visit. */
    before: { path: string; people: People; visits: number }[];
    after: { path: string; people: People; visits: number }[];
  };
  retention: {
    cohorts: {
      /** Monday of the week they were first seen. */
      week: string;
      people: People;
      /** `returned` counts only people for whom that week is over, as `eligible` does. */
      weeks: { week: number; eligible: number; returned: People }[];
    }[];
  };
  funnel: {
    /** People who got at least this far, in step order. */
    steps: People[];
    devices: { device: Device; steps: People[] }[];
  };
  pipeline: {
    events: number;
    people: People;
    lastEventAt: number | null;
    lastReceivedAt: number | null;
    /** In the queue, not stored yet. */
    waiting: number;
    deadLetters: number;
    bytes: number;
    /** By hour of arrival, for the last two days. Delays are in seconds. */
    hourly: { hour: number; events: number; delayP50: number; delayP95: number }[];
    names: { name: UsageEventName; events: number }[];
  };
};

export const periodStart = ({ days, to }: { days: number; to: number }) => to - days * DAY_MS;
