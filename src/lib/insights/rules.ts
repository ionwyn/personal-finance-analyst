import { addUtcDays, fromISODate, type ISODate, toISODate } from "@/lib/calendar/dates";
import { normalizeMerchant } from "@/lib/cycles/utils";
import { formatCurrency, formatMonthDay, formatUtcDate, plural } from "@/lib/format";
import { median } from "@/lib/planning/pay-schedule";

// ─── "For you" rules ────────────────────────────────────────────────────────
// Plain rules over data the app already has. Each one either has something
// specific to say, with the numbers, or says nothing.

export type InsightTone = "alert" | "watch" | "good" | "info";

export type Insight = {
  /** Stable for as long as it is the same piece of news, so dismissing it sticks. */
  key: string;
  kind: InsightKind;
  tone: InsightTone;
  title: string;
  detail: string;
  href: string;
  action: string;
  /** The category it's about, for its picture. */
  category?: string;
  /** How much of a budget is gone, for a bar. */
  budget?: { spent: number; cap: number };
};

export type InsightKind =
  | "low_balance"
  | "sync_problem"
  | "sync_ending"
  | "new_accounts"
  | "budget_over"
  | "budget_pace"
  | "double_charge"
  | "price_change"
  | "new_merchant"
  | "category_up"
  | "card_use"
  | "goal_pace"
  | "goal_reached"
  | "bills_week"
  | "confirm_bills"
  | "spending_down";

export type InsightTxn = {
  id: string;
  date: ISODate;
  accountId: string;
  name: string;
  merchantName: string | null;
  amount: number;
  category: string | null;
  /** Not final yet: the bank may still drop it, or post it under another id. */
  pending: boolean;
};

export type InsightConnection = {
  id: string;
  name: string;
  failing: boolean;
  /** Only linking it again brings it back. */
  disconnected?: boolean;
  /** The day it stops working unless someone signs in again. */
  stopsOn?: ISODate | null;
  /** The day the bank said it has accounts that aren't here yet. */
  newAccountsOn?: ISODate | null;
  hoursSinceSync: number | null;
};

export type InsightInput = {
  today: ISODate;
  /** Spending only (no transfers, income or card payments), about six months. */
  spending: InsightTxn[];
  forecast: {
    firstBelowZero: ISODate | null;
    firstBelowAlert: ISODate | null;
    lowest: { date: ISODate; balance: number };
    cushion: number;
  } | null;
  billsNextWeek: { label: string; amount: number }[];
  unconfirmedBills: number;
  budgets: { id: string; category: string; label: string; cap: number; spent: number }[];
  goals: {
    id: string;
    name: string;
    target: number;
    saved: number;
    startDate: string | null;
    targetDate: string | null;
  }[];
  cards: { id: string; name: string; owed: number; limit: number }[];
  connections: InsightConnection[];
  categoryLabel: (raw: string) => string;
};

const money = (value: number) => formatCurrency(Math.round(value)).replace(/\.00$/, "");
const exact = (value: number) => formatCurrency(value);
const daysAgo = (today: ISODate, days: number) => toISODate(addUtcDays(fromISODate(today), -days));
const merchantOf = (t: InsightTxn) => t.merchantName ?? t.name;
/** Transactions shows 30 days unless told otherwise, which would hide the history. */
const searchFor = (merchant: string, today: ISODate) =>
  `/app/transactions?q=${encodeURIComponent(merchant)}&from=${daysAgo(today, 180)}`;

const DAY_MS = 86_400_000;
const daysBetween = (a: ISODate, b: ISODate) =>
  Math.round((fromISODate(b).getTime() - fromISODate(a).getTime()) / DAY_MS);

function groupByMerchant(spending: InsightTxn[]): Map<string, InsightTxn[]> {
  const groups = new Map<string, InsightTxn[]>();
  for (const txn of spending) {
    if (txn.amount <= 0) continue;
    const key = normalizeMerchant(merchantOf(txn));
    const group = groups.get(key);
    if (group) group.push(txn);
    else groups.set(key, [txn]);
  }
  for (const group of groups.values()) group.sort((a, b) => a.date.localeCompare(b.date));
  return groups;
}

export function lowBalance({ forecast }: InsightInput): Insight[] {
  const date = forecast?.firstBelowZero ?? forecast?.firstBelowAlert;
  if (!forecast || !date) return [];
  const overdrawn = Boolean(forecast.firstBelowZero);
  return [
    {
      // Keyed by month: the exact day drifts a little with every purchase.
      key: `low_balance:${overdrawn ? "zero" : "cushion"}:${date.slice(0, 7)}`,
      kind: "low_balance",
      tone: overdrawn ? "alert" : "watch",
      title: overdrawn
        ? `Chequing could run out around ${formatUtcDate(date)}`
        : `Chequing could dip below ${money(forecast.cushion)} around ${formatUtcDate(date)}`,
      detail: `The low point is about ${money(forecast.lowest.balance)} on ${formatUtcDate(forecast.lowest.date)}.`,
      href: "/app/plan?tab=forecast",
      action: "See the forecast",
    },
  ];
}

export function syncProblems({ connections, today }: InsightInput): Insight[] {
  const alert = { tone: "alert" as const, href: "/app/accounts" };
  return connections.flatMap((c): Insight[] => {
    if (c.disconnected) {
      return [
        {
          ...alert,
          key: `sync_problem:${c.id}:disconnected`,
          kind: "sync_problem",
          title: `${c.name} is disconnected`,
          detail: "Link it again to carry on. Your history stays.",
          action: "Link it again",
        },
      ];
    }
    if (c.failing || (c.hoursSinceSync !== null && c.hoursSinceSync > 72)) {
      return [
        {
          ...alert,
          key: `sync_problem:${c.id}:${c.failing ? "failing" : "stale"}:${today.slice(0, 7)}`,
          kind: "sync_problem",
          title: c.failing
            ? `${c.name} has stopped updating`
            : `${c.name} hasn't updated in ${Math.floor((c.hoursSinceSync ?? 0) / 24)} days`,
          detail: "Numbers here may be out of date until it's fixed.",
          href: "/app/sync",
          action: "Check the connection",
        },
      ];
    }
    const news: Insight[] = [];
    if (c.stopsOn) {
      news.push({
        ...alert,
        key: `sync_ending:${c.id}:${c.stopsOn}`,
        kind: "sync_ending",
        title: `${c.name} will stop updating ${
          c.stopsOn > today ? `around ${formatMonthDay(fromISODate(c.stopsOn))}` : "soon"
        }`,
        detail: "The bank wants you to sign in again. Do it before then and nothing is missed.",
        action: "Sign in again",
      });
    }
    if (c.newAccountsOn) {
      news.push({
        key: `new_accounts:${c.id}:${c.newAccountsOn}`,
        kind: "new_accounts",
        tone: "info",
        title: `${c.name} has accounts that aren't here yet`,
        detail: "You choose which ones to add.",
        href: "/app/accounts",
        action: "Choose accounts",
      });
    }
    return news;
  });
}

export function budgetPace({ budgets, today }: InsightInput): Insight[] {
  const month = today.slice(0, 7);
  const day = Number(today.slice(8, 10));
  const start = fromISODate(`${month}-01`);
  const daysInMonth = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)
  ).getUTCDate();

  return budgets.flatMap((budget): Insight[] => {
    if (budget.cap <= 0) return [];
    if (budget.spent > budget.cap) {
      return [
        {
          key: `budget_over:${budget.id}:${month}`,
          kind: "budget_over",
          tone: "watch",
          title: `${budget.label} is ${money(budget.spent - budget.cap)} over budget`,
          detail: `${money(budget.spent)} spent of ${money(budget.cap)}, with ${plural(daysInMonth - day, "day")} left this month.`,
          href: "/app/budgets",
          action: "Open budgets",
          category: budget.category,
          budget: { spent: budget.spent, cap: budget.cap },
        },
      ];
    }
    // Too early in the month, one grocery run looks like a runaway budget.
    const projected = (budget.spent / day) * daysInMonth;
    if (day < 8 || projected < budget.cap * 1.1) return [];
    const perDay = (budget.cap - budget.spent) / Math.max(1, daysInMonth - day);
    return [
      {
        key: `budget_pace:${budget.id}:${month}`,
        kind: "budget_pace",
        tone: "watch",
        title: `${budget.label} is on pace for ${money(projected)}, over your ${money(budget.cap)} budget`,
        detail: `Keeping it to ${money(perDay)} a day would bring you in on budget.`,
        href: "/app/budgets",
        action: "Open budgets",
        category: budget.category,
        budget: { spent: budget.spent, cap: budget.cap },
      },
    ];
  });
}

/** Two identical charges close together, at a place where that isn't normal. */
export function doubleCharges({ spending, today }: InsightInput): Insight[] {
  const recent = daysAgo(today, 14);
  const found: Insight[] = [];
  // Two pending charges are often one payment that was tried twice, and one of them disappears.
  const final = spending.filter((txn) => !txn.pending);
  for (const group of groupByMerchant(final).values()) {
    const pairs = group.slice(1).flatMap((txn, i) => {
      const previous = group[i];
      const same =
        txn.accountId === previous.accountId &&
        txn.amount === previous.amount &&
        txn.amount >= 5 &&
        daysBetween(previous.date, txn.date) <= 1;
      // Two on the same day come in any order, and the key below has to stay the same.
      return same ? [{ ...txn, id: txn.id > previous.id ? txn.id : previous.id }] : [];
    });
    // Bus fares and daily coffees repeat all the time. One pair in six months doesn't.
    if (pairs.length !== 1 || pairs[0].date < recent) continue;
    const [txn] = pairs;
    found.push({
      key: `double_charge:${txn.id}`,
      kind: "double_charge",
      tone: "alert",
      title: `${merchantOf(txn)} may have charged you twice`,
      detail: `Two charges of ${exact(txn.amount)} around ${formatUtcDate(txn.date)}.`,
      href: searchFor(merchantOf(txn), today),
      action: "Check the charges",
    });
  }
  return found;
}

/** A steady bill whose latest charge is higher than it has been. */
export function priceChanges({ spending, today }: InsightInput): Insight[] {
  const recent = daysAgo(today, 35);
  const found: { insight: Insight; perYear: number }[] = [];
  for (const group of groupByMerchant(spending).values()) {
    if (group.length < 4) continue;
    const latest = group[group.length - 1];
    if (latest.date < recent) continue;
    const before = group.slice(0, -1);
    const usual = median(before.map((t) => t.amount));
    const gap = median(before.slice(1).map((t, i) => daysBetween(before[i].date, t.date)));
    const steady = before.every((t) => Math.abs(t.amount - usual) <= usual * 0.02);
    const monthly = gap >= 26 && gap <= 33;
    const increase = latest.amount - usual;
    if (!steady || !monthly || increase < 0.5 || increase < usual * 0.02) continue;
    // Many times the usual price is a different purchase, not a price rise.
    if (latest.amount > usual * 2) continue;
    found.push({
      perYear: increase * 12,
      insight: {
        key: `price_change:${normalizeMerchant(merchantOf(latest))}:${latest.amount.toFixed(2)}`,
        kind: "price_change",
        tone: "watch",
        title: `${merchantOf(latest)} went up to ${exact(latest.amount)}`,
        detail: `It was ${exact(usual)}. That's ${money(increase * 12)} more a year.`,
        href: searchFor(merchantOf(latest), today),
        action: "See past charges",
      },
    });
  }
  return found.sort((a, b) => b.perYear - a.perYear).map((f) => f.insight);
}

/** The biggest recent charge somewhere the account has never been used before. */
export function newMerchant({ spending, today }: InsightInput): Insight[] {
  const recent = daysAgo(today, 7);
  const oldest = spending.reduce((min, t) => (t.date < min ? t.date : min), today);
  // Without a few months of history every merchant is new.
  if (daysBetween(oldest, today) < 60) return [];
  const threshold = Math.max(150, 3 * median(spending.map((t) => t.amount).filter((a) => a > 0)));

  const candidates = [...groupByMerchant(spending).values()]
    .filter((group) => group.length === 1)
    .map(([txn]) => txn)
    .filter((txn) => txn.date >= recent && txn.amount >= threshold)
    .sort((a, b) => b.amount - a.amount);
  if (candidates.length === 0) return [];
  const [txn] = candidates;
  return [
    {
      key: `new_merchant:${txn.id}`,
      kind: "new_merchant",
      tone: "info",
      title: `First time at ${merchantOf(txn)}: ${exact(txn.amount)}`,
      detail: `Charged on ${formatUtcDate(txn.date)}. Worth a quick look if you don't recognise it.`,
      href: searchFor(merchantOf(txn), today),
      action: "See the charge",
    },
  ];
}

/** Spending so far this month against the same days of the last three months. */
function monthToDate({ spending, today }: InsightInput) {
  const day = Number(today.slice(8, 10));
  const month = today.slice(0, 7);
  const oldest = spending.reduce((min, t) => (t.date < min ? t.date : min), today);
  const thisMonth = fromISODate(`${month}-01`);
  const previous = [1, 2, 3]
    .map((back) =>
      toISODate(
        new Date(Date.UTC(thisMonth.getUTCFullYear(), thisMonth.getUTCMonth() - back, 1))
      ).slice(0, 7)
    )
    .filter((key) => `${key}-01` >= oldest);

  const totals = new Map<string, { now: number; before: number }>();
  for (const txn of spending) {
    if (Number(txn.date.slice(8, 10)) > day) continue;
    const key = txn.date.slice(0, 7);
    const isNow = key === month;
    if (!isNow && !previous.includes(key)) continue;
    const category = txn.category ?? "";
    const entry = totals.get(category) ?? { now: 0, before: 0 };
    if (isNow) entry.now += txn.amount;
    else entry.before += txn.amount / previous.length;
    totals.set(category, entry);
  }
  return { day, month, monthsCompared: previous.length, totals };
}

export function categoryUp(input: InsightInput): Insight[] {
  const { day, month, monthsCompared, totals } = monthToDate(input);
  if (day < 8 || monthsCompared < 2) return [];
  const rises = [...totals]
    .filter(([category, t]) => category && t.before >= 20 && t.now >= t.before * 1.5)
    .map(([category, t]) => ({ category, ...t, extra: t.now - t.before }))
    .filter((rise) => rise.extra >= 100)
    .sort((a, b) => b.extra - a.extra);
  if (rises.length === 0) return [];
  const [top] = rises;
  const label = input.categoryLabel(top.category);
  const biggest = input.spending
    .filter((t) => t.category === top.category && t.date.startsWith(month))
    .reduce((max, t) => (t.amount > max.amount ? t : max));
  return [
    {
      key: `category_up:${top.category}:${month}`,
      kind: "category_up",
      tone: "watch",
      title: `${label} is ${money(top.extra)} higher than usual this month`,
      detail:
        biggest.amount >= top.extra * 0.6
          ? `Mostly one charge: ${money(biggest.amount)} at ${merchantOf(biggest)}.`
          : `${money(top.now)} so far, against about ${money(top.before)} by this day in recent months.`,
      href: "/app/spending-insight",
      action: "See what's behind it",
      category: top.category,
    },
  ];
}

export function spendingDown(input: InsightInput): Insight[] {
  const { day, month, monthsCompared, totals } = monthToDate(input);
  if (day < 8 || monthsCompared < 2) return [];
  let now = 0;
  let before = 0;
  for (const t of totals.values()) {
    now += t.now;
    before += t.before;
  }
  const saved = before - now;
  if (before <= 0 || saved < 50 || now > before * 0.9) return [];
  return [
    {
      key: `spending_down:${month}`,
      kind: "spending_down",
      tone: "good",
      title: `You've spent ${money(saved)} less than usual so far this month`,
      detail: `${money(now)} by day ${day}, against about ${money(before)} in recent months.`,
      href: "/app/recap",
      action: "See your month",
    },
  ];
}

export function cardUse({ cards, today }: InsightInput): Insight[] {
  return cards.flatMap((card): Insight[] => {
    const use = card.limit > 0 ? card.owed / card.limit : 0;
    if (use < 0.3) return [];
    const toThirty = card.owed - card.limit * 0.3;
    return [
      {
        key: `card_use:${card.id}:${today.slice(0, 7)}`,
        kind: "card_use",
        tone: use >= 0.75 ? "alert" : "watch",
        title: `${card.name} is at ${Math.round(use * 100)}% of its limit`,
        detail: `Credit scores tend to favour staying under 30%. That's ${money(toThirty)} less than you owe now.`,
        href: "/app/plan?tab=debt",
        action: "Plan a payoff",
      },
    ];
  });
}

export function goals({ goals: list, today }: InsightInput): Insight[] {
  return list.flatMap((goal): Insight[] => {
    if (goal.target > 0 && goal.saved >= goal.target) {
      return [
        {
          key: `goal_reached:${goal.id}:${goal.target}`,
          kind: "goal_reached",
          tone: "good",
          title: `You reached your ${goal.name} goal`,
          detail: `${money(goal.saved)} saved toward ${money(goal.target)}. Nicely done.`,
          href: "/app/budgets",
          action: "See your goals",
        },
      ];
    }
    if (!goal.targetDate) return [];
    const end = goal.targetDate.slice(0, 10);
    const daysLeft = daysBetween(today, end);
    const remaining = goal.target - goal.saved;
    if (daysLeft <= 0) return [];
    const start = goal.startDate?.slice(0, 10);
    if (!start || start >= today) return [];
    const elapsed = daysBetween(start, today) / Math.max(1, daysBetween(start, end));
    // Say something once it is meaningfully behind, not for a day's wobble.
    if (elapsed < 0.1 || goal.saved >= goal.target * elapsed * 0.9) return [];
    return [
      {
        key: `goal_pace:${goal.id}:${today.slice(0, 7)}`,
        kind: "goal_pace",
        tone: "watch",
        title: `${goal.name} needs ${money(remaining / Math.max(1, daysLeft / 30.44))} a month to finish on time`,
        detail: `${money(goal.saved)} of ${money(goal.target)} saved, due ${formatUtcDate(end)}.`,
        href: "/app/budgets",
        action: "Adjust the goal",
      },
    ];
  });
}

export function billsNextWeek({ billsNextWeek: bills, today }: InsightInput): Insight[] {
  const total = bills.reduce((sum, bill) => sum + bill.amount, 0);
  if (total < 1) return [];
  const names = bills.map((bill) => bill.label);
  const listed =
    names.length <= 3
      ? names.join(", ")
      : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
  return [
    {
      key: `bills_week:${today.slice(0, 7)}:${names.slice().sort().join("|")}`,
      kind: "bills_week",
      tone: "info",
      title: `${money(total)} in bills over the next 7 days`,
      detail: `${listed}.`,
      href: "/app/calendar",
      action: "Open the calendar",
    },
  ];
}

export function confirmBills({ unconfirmedBills, today }: InsightInput): Insight[] {
  if (unconfirmedBills === 0) return [];
  return [
    {
      key: `confirm_bills:${unconfirmedBills}:${today.slice(0, 7)}`,
      kind: "confirm_bills",
      tone: "info",
      title: `${unconfirmedBills} possible ${unconfirmedBills === 1 ? "bill" : "bills"} to confirm`,
      detail: "Confirmed bills make your forecast and pay cycles more accurate.",
      href: "/app/cycles",
      action: "Review them",
    },
  ];
}

const TONE_ORDER: Record<InsightTone, number> = { alert: 0, watch: 1, good: 2, info: 3 };

export function findInsights(input: InsightInput): Insight[] {
  const all = [
    ...lowBalance(input),
    ...syncProblems(input),
    ...doubleCharges(input),
    ...cardUse(input),
    ...budgetPace(input),
    ...priceChanges(input).slice(0, 3),
    ...categoryUp(input),
    ...goals(input),
    ...spendingDown(input),
    ...newMerchant(input),
    ...billsNextWeek(input),
    ...confirmBills(input),
  ];
  // Rules run most-important-first, and sort is stable, so ties keep that order.
  return all.sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone]);
}
