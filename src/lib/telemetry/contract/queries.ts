import { z } from "zod";

import { DAY_MS, type Device, type UsageEventName } from "./events";
import { EXPERIMENT_IDS, type Variant } from "./experiments";
import type { ToolId, ToolWeights } from "./tools";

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
  experiment: z
    .object({
      experiment: z.enum(EXPERIMENT_IDS),
      run: z.int().min(1),
      /** People who first saw it in this time. */
      from: z.int().positive(),
      to: z.int().positive(),
      /** The present. Who came less than a week before this can't be judged yet. */
      now: z.int().positive(),
    })
    .refine(({ from, to }) => from <= to),
  leaving: z.object({ to: z.int().positive() }),
  nextTool: z.object({ to: z.int().positive() }),
  pipeline: z.object({ to: z.int().positive() }),
  live: z.object({ to: z.int().positive() }),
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

export type Alert = {
  kind: "error" | "rage_click" | "dead_click";
  path: string;
  from: number;
  /** The last minute in which it was still true. */
  to: number;
  /** In the worst 10 minutes. */
  times: number;
  /** How many there would have been if those were like the hour before. */
  usual: number;
  people: People;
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
  experiment: {
    variants: Record<
      Variant,
      {
        /** Everyone who saw this version. */
        people: People;
        /** Of those, the ones who first saw it at least a week ago. Only they count below. */
        judged: People;
        /** Reached the goal within a week of first seeing it. */
        reached: People;
        /** Ran into an error, or into a page that loads slowly, in that same week. */
        errors: People;
        slow: People;
      }
    >;
    /** Saw both versions, which shouldn't happen. Left out of everything above. */
    mixed: People;
  };
  /** Who may stop coming in the next two weeks. See predictions.ts. */
  leaving: {
    /** One for every person on every day the model learned from. */
    learnedFrom: number;
    /** In the order of LEAVING_INPUTS, then a constant. Null without enough to learn from. */
    weights: number[] | null;
    /**
     * On weeks it hasn't seen. `model` and `guess` are how often each says rightly which of
     * two people will leave; 0.5 is a coin toss. The guess goes by the last visit alone.
     */
    test: { people: People; left: People; model: number; guess: number } | null;
    /** The same people, by the chance the model gave them. */
    bands: { band: number; people: People; expected: number; left: People }[];
    /** People seen in the last two weeks, and how many of them are likely to leave. */
    now: { people: People; likely: People };
  };
  /** Which tool someone would start to use next. */
  nextTool: {
    learnedFrom: number;
    weights: ToolWeights;
    /** People for whom the first suggestion was right, on weeks it hasn't seen. */
    test: {
      people: People;
      model: People;
      popular: People;
      onlyModel: People;
      onlyPopular: People;
    } | null;
    tools: {
      id: ToolId;
      /** Active people who never opened it. */
      people: People;
      /** Of those, the ones for whom it would be the suggestion. */
      first: People;
      /** The share who open it within two weeks, of everyone who hadn't yet. */
      usually: number;
    }[];
  };
  live: {
    /** Whether anything works on events while they arrive. Without it, only `minutes` is filled. */
    processing: boolean;
    /** Seen in the last 5 minutes. */
    people: People;
    pages: { path: string; people: People }[];
    /** Seen in the last hour. */
    lastHour: People;
    /** The last hour, one row for every minute. */
    minutes: { minute: number; events: number }[];
    /** Times in the last day when a page suddenly got much worse, newest first. */
    alerts: Alert[];
    /** Visits that ended in the last day. */
    visits: {
      finished: number;
      people: People;
      /** Middle values. */
      seconds: number;
      pages: number;
      /** With more than one tab open. */
      severalTabs: number;
    };
  };
  pipeline: {
    /** Whether Flink is working on events while they arrive. */
    processing: boolean;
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
