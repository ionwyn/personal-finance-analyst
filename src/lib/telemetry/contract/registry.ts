// ─── Things in the app that can be named in a usage event ───────────────────
// Label something in the interface with one of these ids and the browser tracker
// does the rest: `data-track` for a button or link, `data-widget` for a panel and
// `data-form` for a group of fields. The labels are fixed words, so an event can
// only ever say which control it was, never what was in it.
//
// registry.test.ts keeps this file and the interface in step.

export const FEATURES = {
  "account.choose": "Choose a bank's accounts",
  "account.link": "Connect a bank",
  "account.reconnect": "Sign in to a bank again",
  "account.sync": "Sync a bank",
  "brokerage.link": "Connect a brokerage",
  "brokerage.reconnect": "Reconnect a brokerage",
  "brokerage.sync": "Sync a brokerage",
  "budget.add": "Add a category cap",
  "budget.edit": "Change a category cap",
  "budget.remove": "Remove a category cap",
  "calculator.save": "Save a calculation",
  "calendar.day": "Open a day in the calendar",
  "cycle.confirm-bill": "Confirm a suggested bill",
  "cycle.mark-paid": "Mark a bill as paid",
  "cycle.sweep": "Note money moved to savings",
  "debt.new": "Start adding a debt",
  "goal.edit": "Edit a savings goal",
  "goal.idea": "Pick an idea for a savings goal",
  "goal.new": "Start a savings goal",
  "menu.more": "Open the phone's menu",
  "notifications.on": "Turn on notifications",
  "setup.hide": "Hide the setup guide",
  "supply-chain.path": "Find a path between two companies",
  "supply-chain.search": "Look up a company's suppliers",
  "supply-chain.simulate": "Simulate a supplier failing",
  "theme.change": "Change the theme",
  "tip.hide": "Stop showing tips",
  "tip.open": "Open what a tip suggests",
  "transaction.category": "Change a transaction's category",
  "transactions.export": "Export transactions",
  "transactions.filter": "Open more transaction filters",
  "watchlist.add": "Add to the watchlist",
  "watchlist.remove": "Remove from the watchlist",
} as const;

export const WIDGETS = {
  "budgets.caps": "Category caps",
  "budgets.goals": "Savings goals",
  "dashboard.accounts": "Linked accounts",
  "dashboard.cashflow": "Cashflow",
  "dashboard.categories": "Spend by category",
  "dashboard.for-you": "For you",
  "dashboard.insights": "Insights",
  "dashboard.investments": "Investments",
  "dashboard.kpis": "Key figures",
  "dashboard.net-worth": "Net worth",
  "dashboard.setup": "Setup guide",
  "dashboard.supply-chain": "Supply chain risk",
  "dashboard.transactions": "Recent transactions",
  "plan.afford": "Can I afford it?",
  "plan.debts": "What you owe",
  "plan.health": "Financial health",
  "recap.highlights": "Recap highlights",
} as const;

export const FORMS = {
  budget: "Category cap",
  "custom-category": "Own category",
  debt: "Debt",
  goal: "Savings goal",
  income: "Income source",
  "pay-cycle": "Pay cycle",
  "recurring-expense": "Recurring expense",
  "savings-destination": "Savings destination",
  "safety-buffer": "Safety buffer",
  "settlement-pattern": "Settlement pattern",
} as const;

export type FeatureId = keyof typeof FEATURES;
export type WidgetId = keyof typeof WIDGETS;
export type FormId = keyof typeof FORMS;

export const isFeature = (id: unknown): id is FeatureId =>
  typeof id === "string" && Object.hasOwn(FEATURES, id);
export const isWidget = (id: unknown): id is WidgetId =>
  typeof id === "string" && Object.hasOwn(WIDGETS, id);
export const isForm = (id: unknown): id is FormId =>
  typeof id === "string" && Object.hasOwn(FORMS, id);
