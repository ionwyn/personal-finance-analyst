// ─── Parts of the app worth suggesting ──────────────────────────────────────
// Someone who never opened one of these may see a tip about it on the dashboard. Which
// one comes from a model trained in the event platform, once that beats a simple guess.
// Everything here also runs in the simulator, so both sides choose the same way.

export type Tool = { path: string; name: string; about: string };

/** In the order to suggest them while there is no model to go by. */
export const TOOLS = {
  budgets: {
    path: "/app/budgets",
    name: "Budgets & Goals",
    about: "Set a limit for a category, or save towards something.",
  },
  plan: {
    path: "/app/plan",
    name: "Planning",
    about: "See how your balance may move over the coming weeks and years.",
  },
  recap: {
    path: "/app/recap",
    name: "Monthly Recap",
    about: "Look back at last month in a minute.",
  },
  cycles: {
    path: "/app/cycles",
    name: "Pay Cycles",
    about: "See what’s left to spend until your next payday.",
  },
  calendar: {
    path: "/app/calendar",
    name: "Calendar",
    about: "Paydays, bills and savings goals, day by day.",
  },
  "spending-insight": {
    path: "/app/spending-insight",
    name: "Spending Insight",
    about: "See what changed in your spending, and why.",
  },
  markets: {
    path: "/app/markets",
    name: "Markets",
    about: "Follow the prices of what you hold and what you watch.",
  },
} as const satisfies Record<string, Tool>;

export type ToolId = keyof typeof TOOLS;
export const TOOL_IDS = Object.keys(TOOLS) as ToolId[];
export const TOOL_PATHS = TOOL_IDS.map((id): string => TOOLS[id].path);
export const isTool = (id: unknown): id is ToolId =>
  typeof id === "string" && Object.hasOwn(TOOLS, id);

/** What the model looks at: whether someone opened these in the last 28 days. */
export const TOOL_INPUTS: readonly string[] = [
  ...TOOL_PATHS,
  "/app/accounts",
  "/app/transactions",
  "/app/portfolio",
  "/app/portfolio/[id]",
  "/app/settings",
];
export const TOOL_INPUT_DAYS = 28;

/** For each tool, how much every input counts, and then a constant. */
export type ToolWeights = Partial<Record<ToolId, number[]>>;

/** Before this, someone may simply not have got round to it yet. */
export const TIP_AFTER = { days: 7, visits: 3 };

/** Higher means more likely to start using it. */
export function scoreTool(weights: number[], recent: ReadonlySet<string>) {
  return TOOL_INPUTS.reduce(
    (sum, path, i) => sum + (recent.has(path) ? weights[i] : 0),
    weights[TOOL_INPUTS.length]
  );
}

/** Null when they have opened everything already. */
export function suggestTool({
  opened,
  recent = opened,
  weights = {},
}: {
  /** Pages they have ever opened. */
  opened: ReadonlySet<string>;
  /** Pages they opened in the last 28 days. */
  recent?: ReadonlySet<string>;
  weights?: ToolWeights;
}): ToolId | null {
  const untried = TOOL_IDS.filter((id) => !opened.has(TOOLS[id].path));
  const scored = untried.flatMap((id) => {
    const own = weights[id];
    return own ? [{ id, score: scoreTool(own, recent) }] : [];
  });
  if (scored.length === 0) return untried[0] ?? null;
  return scored.reduce((best, next) => (next.score > best.score ? next : best)).id;
}
