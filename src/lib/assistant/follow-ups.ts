import type { AnswerTrailer } from "@/lib/assistant/stream-protocol";

type Next = Pick<AnswerTrailer, "followUps" | "source">;

const OVERVIEW: Next = {
  followUps: ["How am I doing overall?", "What changed from last month?"],
  source: { label: "Dashboard", href: "/app?home=1" },
};

/** Where an answer came from, and what people tend to ask next. */
const BY_EVIDENCE: Record<string, Next> = {
  transactions: {
    followUps: ["Which merchants do I spend the most at?", "How does that compare to last month?"],
    source: { label: "Transactions", href: "/app/transactions" },
  },
  merchant: {
    followUps: ["What are my subscriptions?", "Where can I cut back?"],
    source: { label: "Spending Insight", href: "/app/spending-insight" },
  },
  category: {
    followUps: ["What changed from last month?", "Am I over budget?"],
    source: { label: "Spending Insight", href: "/app/spending-insight" },
  },
  category_history: {
    followUps: ["What changed from last month?", "Where can I cut back?"],
    source: { label: "Spending Insight", href: "/app/spending-insight" },
  },
  period_comparison: {
    followUps: ["Where can I cut back?", "Am I over budget?"],
    source: { label: "Monthly Recap", href: "/app/recap" },
  },
  budget_status: {
    followUps: ["What pushed me over?", "Where can I cut back?"],
    source: { label: "Budgets & Goals", href: "/app/budgets" },
  },
  cycle_status: {
    followUps: ["Will I run short before payday?", "What bills are coming up?"],
    source: { label: "Pay Cycles", href: "/app/cycles" },
  },
  recurring_spend: {
    followUps: ["Did any of my bills go up?", "Where can I cut back?"],
    source: { label: "Pay Cycles", href: "/app/cycles" },
  },
  cashflow_runway: {
    followUps: ["Will I run short this month?", "Can I afford a $500 purchase next week?"],
    source: { label: "Planning", href: "/app/plan?tab=forecast" },
  },
  cash_forecast: {
    followUps: ["What bills are coming up?", "How can I save more this month?"],
    source: { label: "Planning", href: "/app/plan?tab=forecast" },
  },
  debt_payoff: {
    followUps: ["What if I paid $200 more a month?", "Can I afford to pay extra this month?"],
    source: { label: "Planning", href: "/app/plan?tab=debt" },
  },
  money_checkup: {
    followUps: ["Will I run short this month?", "How can I save more?"],
    source: { label: "Planning", href: "/app/plan" },
  },
  savings_goals: {
    followUps: ["How can I save more?", "How am I doing overall?"],
    source: { label: "Budgets & Goals", href: "/app/budgets" },
  },
  savings_advice: {
    followUps: ["What are my subscriptions?", "Am I over budget?"],
    source: { label: "Spending Insight", href: "/app/spending-insight" },
  },
  account_status: {
    followUps: ["Will I run short this month?", "What's my net worth?"],
    source: { label: "Accounts", href: "/app/accounts" },
  },
  investment_exposure: {
    followUps: ["Which holding is up the most?", "What's my net worth?"],
    source: { label: "Portfolio", href: "/app/portfolio" },
  },
};

export function whatsNext(evidenceKind: string | undefined): Next {
  if (evidenceKind === "previous_answer") return { followUps: [] };
  return (evidenceKind && BY_EVIDENCE[evidenceKind]) || OVERVIEW;
}
