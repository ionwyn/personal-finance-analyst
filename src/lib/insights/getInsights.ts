import { appToday, endExclusive } from "@/lib/app-day";
import { getBudgetGoalData } from "@/lib/budgets/getBudgetGoalData";
import { addUtcDays, addUtcMonths, fromISODate, toISODate } from "@/lib/calendar/dates";
import { formatCategoryName } from "@/lib/spending/category";
import { findInsights, type Insight } from "@/lib/insights/rules";
import { forecastCash } from "@/lib/planning/forecast";
import { getPlanData } from "@/lib/planning/getPlanData";
import { prisma } from "@/lib/prisma";
import { spendingWhere } from "@/lib/spending/classify";

/** Far enough to act on, near enough to be right. */
const LOOKAHEAD_DAYS = 30;

export async function getInsights(tenantId: string, now: Date = new Date()): Promise<Insight[]> {
  const today = appToday(now);
  const todayIso = toISODate(today);

  const [plan, budgetData, transactions, cards, items, brokerages, dismissed] = await Promise.all([
    getPlanData(tenantId, now),
    getBudgetGoalData(tenantId, now),
    prisma.plaidTransaction.findMany({
      where: spendingWhere(tenantId, addUtcMonths(today, -6), endExclusive(today)),
      select: {
        id: true,
        date: true,
        accountId: true,
        name: true,
        merchantName: true,
        amount: true,
        categoryPrimary: true,
        pending: true,
      },
    }),
    prisma.plaidAccount.findMany({
      where: { tenantId, tracked: true, type: "credit" },
      select: { id: true, name: true, currentBalance: true, limit: true },
    }),
    prisma.plaidItem.findMany({
      where: { tenantId },
      select: {
        id: true,
        institutionName: true,
        status: true,
        lastSyncAt: true,
        disconnectsAt: true,
        newAccountsAt: true,
      },
    }),
    prisma.snapTradeConnection.findMany({
      where: { tenantId },
      select: { id: true, brokerageName: true, name: true, status: true, lastSyncAt: true },
    }),
    prisma.insightDismissal.findMany({ where: { tenantId }, select: { key: true } }),
  ]);

  const { forecast: source, settings } = plan;
  const forecast = source.accountNames.length
    ? forecastCash({
        today: todayIso,
        days: LOOKAHEAD_DAYS,
        startBalance: source.startBalance,
        events: source.events,
        everyday: source.everyday,
        lowBalanceAlert: settings.lowBalanceAlert,
      })
    : null;
  const weekEnd = toISODate(addUtcDays(fromISODate(todayIso), 7));
  const hidden = new Set(dismissed.map((d) => d.key));
  const hoursSince = (sync: Date | null) =>
    sync ? (now.getTime() - sync.getTime()) / 3_600_000 : null;

  return findInsights({
    today: todayIso,
    spending: transactions.map((t) => ({
      id: t.id,
      date: toISODate(t.date),
      accountId: t.accountId,
      name: t.name,
      merchantName: t.merchantName,
      amount: Number(t.amount),
      category: t.categoryPrimary,
      pending: t.pending,
    })),
    forecast: forecast ? { ...forecast, cushion: settings.lowBalanceAlert } : null,
    billsNextWeek: source.events
      .filter((e) => (e.kind === "bill" || e.kind === "card") && !e.pending && e.date <= weekEnd)
      .map((e) => ({ label: e.label, amount: -e.amount })),
    unconfirmedBills: source.unconfirmedBills,
    budgets: budgetData.budgets.map((b) => ({
      id: b.id,
      category: b.categoryPrimary,
      label: b.categoryLabel,
      cap: b.cap,
      spent: b.spent,
    })),
    goals: budgetData.goals,
    cards: cards.map((c) => ({
      id: c.id,
      name: c.name,
      owed: Math.abs(Number(c.currentBalance ?? 0)),
      limit: Number(c.limit ?? 0),
    })),
    connections: [
      ...items.map((item) => ({
        id: item.id,
        name: item.institutionName ?? "A bank connection",
        failing: item.status === "ERROR",
        disconnected: item.status === "DISCONNECTED",
        stopsOn: item.disconnectsAt && toISODate(item.disconnectsAt),
        newAccountsOn: item.newAccountsAt && toISODate(item.newAccountsAt),
        hoursSinceSync: hoursSince(item.lastSyncAt),
      })),
      ...brokerages.map((brokerage) => ({
        id: brokerage.id,
        name: brokerage.brokerageName ?? brokerage.name ?? "A brokerage connection",
        failing: brokerage.status === "ERROR" || brokerage.status === "DISABLED",
        hoursSinceSync: hoursSince(brokerage.lastSyncAt),
      })),
    ],
    categoryLabel: formatCategoryName,
  }).filter((insight) => !hidden.has(insight.key));
}
