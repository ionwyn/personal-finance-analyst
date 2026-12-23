export const PLAN_TABS = ["forecast", "debt", "future"] as const;
export type PlanTab = (typeof PLAN_TABS)[number];
