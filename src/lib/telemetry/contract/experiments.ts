import type { FunnelStep } from "./queries";
import { TOOL_PATHS } from "./tools";

// ─── Experiments ────────────────────────────────────────────────────────────
// An experiment shows half the people a new version of something and the other half the
// usual one, to see whether the new one really helps. What it changes and how it is
// judged is written down here, before it starts. Admin → Behaviour → Experiments only
// starts and stops it.

export const VARIANTS = ["usual", "new"] as const;
export type Variant = (typeof VARIANTS)[number];

export type Experiment = {
  name: string;
  /** What the new version changes, for whoever reads the results. */
  change: string;
  /** What counts as success, in words and as an event. */
  goal: string;
  reached: Partial<FunnelStep> &
    Pick<FunnelStep, "name"> & {
      /** Counts only the first time someone ever does it, on any of these pages. */
      firstOn?: readonly string[];
    };
  /** The share expected to reach it as things are, and the smallest change worth having. */
  usually: number;
  worthwhile: number;
};

export const EXPERIMENTS = {
  "goal-ideas": {
    name: "Ideas for a savings goal",
    change: "The form for a new savings goal offers a few names to pick from.",
    goal: "Saves a savings goal",
    reached: { name: "form_step", target: "goal", detail: "submitted" },
    usually: 0.5,
    worthwhile: 0.15,
  },
  "tool-tip": {
    name: "A tip about something new",
    change: "The dashboard suggests one part of the app the person hasn’t opened yet.",
    goal: "Opens something for the first time",
    reached: { name: "page_view", firstOn: TOOL_PATHS },
    usually: 0.4,
    worthwhile: 0.1,
  },
  // Costs nothing, and shows whether assigning, recording and judging can be trusted.
  "same-twice": {
    name: "The same thing twice",
    change: "Nothing. Both versions are the usual dashboard, so this should find no difference.",
    goal: "Opens Planning",
    reached: { name: "page_view", path: "/app/plan" },
    usually: 0.3,
    worthwhile: 0.06,
  },
} as const satisfies Record<string, Experiment>;

export type ExperimentId = keyof typeof EXPERIMENTS;
export const EXPERIMENT_IDS = Object.keys(EXPERIMENTS) as [ExperimentId, ...ExperimentId[]];
export const experimentInfo = (id: ExperimentId): Experiment => EXPERIMENTS[id];

/** How many people can take part, in percent. */
export const SHARES = [10, 25, 50, 100] as const;
export type Share = (typeof SHARES)[number];

/** Everyone is judged on the same number of days after they first saw their version. */
export const JUDGED_AFTER_DAYS = 7;

/** The simulator's people have only ever been in one run of each. */
export const SIMULATED_RUN = 1;

/** A page load slower than this counts as slow, in milliseconds. */
export const SLOW_LOAD_MS = 2_500;
