import type { Device } from "@contract/events";
import type { FeatureId, WidgetId } from "@contract/registry";

// ─── What is true about the made-up people ──────────────────────────────────
// Every number here was put in on purpose. The dashboards should find them again; if
// they don't, the dashboard is wrong. Change one and the tests tell you what noticed.

export type PersonaId = "planner" | "checker" | "investor" | "visitor";

export type Persona = {
  share: number;
  sessionsPerWeek: number;
  /** Chance each week that they never come back. */
  leavesPerWeek: number;
  /** Where they tend to go next, from anywhere. */
  pages: Partial<Record<PagePath, number>>;
};

type Page = {
  /** Usual seconds of attention. */
  seconds: number;
  widgets?: WidgetId[];
  /** Chance on each visit that they use this. */
  features?: Partial<Record<FeatureId, number>>;
  /** Usual time to show the main content, in milliseconds. */
  loads?: number;
  rageClick?: number;
  deadClick?: number;
};

/** Chances on an ordinary page, which the troubled ones below stand out from. */
export const BASELINE = { loads: 1_400, rageClick: 0.004, deadClick: 0.01, error: 0.003 };

export const PAGES = {
  "/app": {
    seconds: 45,
    widgets: ["dashboard.kpis", "dashboard.for-you", "dashboard.cashflow", "dashboard.categories"],
  },
  "/app/accounts": { seconds: 25, features: { "account.sync": 0.3 } },
  "/app/transactions": {
    seconds: 70,
    features: { "transactions.filter": 0.35, "transactions.export": 0.03 },
  },
  "/app/budgets": { seconds: 60, widgets: ["budgets.caps", "budgets.goals"] },
  "/app/cycles": { seconds: 80, features: { "cycle.mark-paid": 0.25, "cycle.confirm-bill": 0.08 } },
  "/app/plan": { seconds: 110, widgets: ["plan.health", "plan.debts", "plan.afford"] },
  "/app/recap": { seconds: 50, widgets: ["recap.highlights"] },
  "/app/calendar": { seconds: 40, features: { "calendar.day": 0.3 } },
  "/app/spending-insight": { seconds: 60 },
  "/app/portfolio": { seconds: 75 },
  // Slow to load.
  "/app/portfolio/[id]": {
    seconds: 65,
    loads: 4_200,
  },
  "/app/markets": { seconds: 40, features: { "watchlist.add": 0.12 } },
  // Something here looks clickable and isn't.
  "/app/supply-chain/path": {
    seconds: 55,
    rageClick: 0.08,
    deadClick: 0.12,
    features: { "supply-chain.path": 0.4 },
  },
  "/app/settings": { seconds: 35, features: { "theme.change": 0.15 } },
} as const satisfies Record<string, Page>;

export type PagePath = keyof typeof PAGES;
export const pageInfo = (path: PagePath): Page => PAGES[path];

export const PERSONAS: Record<PersonaId, Persona> = {
  planner: {
    share: 0.3,
    sessionsPerWeek: 3,
    leavesPerWeek: 0.04,
    pages: {
      "/app/cycles": 4,
      "/app/budgets": 4,
      "/app/transactions": 3,
      "/app/plan": 3,
      "/app/recap": 1,
      "/app/calendar": 0.6,
      "/app/spending-insight": 0.4,
      "/app": 2,
    },
  },
  checker: {
    share: 0.2,
    sessionsPerWeek: 6,
    leavesPerWeek: 0.02,
    pages: {
      "/app": 5,
      "/app/accounts": 4,
      "/app/transactions": 4,
      "/app/budgets": 1,
      "/app/spending-insight": 0.3,
      "/app/settings": 0.3,
    },
  },
  investor: {
    share: 0.25,
    sessionsPerWeek: 4,
    leavesPerWeek: 0.03,
    pages: {
      "/app/portfolio": 5,
      "/app/markets": 3,
      "/app/portfolio/[id]": 4,
      "/app/supply-chain/path": 1.5,
      "/app/budgets": 0.7,
      "/app": 2,
    },
  },
  visitor: {
    share: 0.25,
    sessionsPerWeek: 1.5,
    leavesPerWeek: 0.35,
    pages: { "/app": 4, "/app/accounts": 2, "/app/budgets": 1.5, "/app/settings": 1 },
  },
};

/** The way to a savings goal. Each person tries at most once, the first time they see it. */
export const GOAL_FUNNEL = {
  /** Of the people who open Budgets, those who press "Start a savings goal". */
  opens: 0.35,
  /** Of those, the ones who begin to fill it in: a 12% drop. */
  starts: 0.88,
  /** Of those, the ones who save it. Much harder on a phone. */
  saves: { phone: 0.45, tablet: 0.6, desktop: 0.75 } satisfies Record<Device, number>,
};

/**
 * What each experiment's new version really changes. Ideas for a name get this many more
 * of the people who begin the form to finish it. "same-twice" changes nothing, on purpose.
 */
export const GOAL_IDEAS_SAVE_MORE = 0.2;

/**
 * Of the people whose dashboard suggests something they haven't opened, those who open it
 * right away, the first time they see a suggestion.
 */
export const TIP_OPENS = 0.2;

/** People who save a goal in their first week are this much less likely to leave. */
export const GOAL_KEEPS_PEOPLE = { withinDays: 7, leavesTimes: 0.5 };

export const DEVICE_SHARE: Record<Device, number> = { phone: 0.45, tablet: 0.1, desktop: 0.45 };

/** Sunday first. */
export const WEEKDAY = [1.15, 1.05, 0.95, 0.95, 1, 1.1, 0.8];

/** How busy each hour is, from midnight UTC. */
export const HOURS = [2, 1, 1, 1, 1, 1, 2, 4, 6, 6, 5, 5, 6, 7, 6, 5, 5, 6, 8, 9, 10, 9, 7, 4];

/** On average, this many pages after the first. */
export const PAGES_PER_SESSION = 3;

/** `--live` breaks this page once an hour, to see whether an alert notices. */
export const LIVE_INCIDENT = {
  path: "/app/plan" as PagePath,
  /** In minutes from the start of every hour of simulating. */
  after: 15,
  lasts: 10,
  error: 0.35,
};
