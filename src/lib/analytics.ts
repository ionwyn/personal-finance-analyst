import type { Prisma } from "@prisma/client";

import {
  appToday,
  daysInUtcMonth,
  formatUtcDay,
  startOfUtcMonth,
  trailingMonthKeys,
} from "@/lib/app-day";
import { addUtcDays, addUtcMonths, toISODate } from "@/lib/calendar/dates";
import { prisma } from "@/lib/prisma";
import { delta, isLiabilityType, numberValue } from "@/lib/analytics/dashboard-helpers";
import {
  buildBalanceSpark,
  buildNetWorthHistory,
  computeBalanceDelta,
  type InvestmentHistory,
} from "@/lib/analytics/balance";
import {
  mapAccountSummary,
  mapInstitutionSummary,
  mapPlaidItemSummary,
} from "@/lib/analytics/mappers";
import { findDuplicatePlaidAccountIds } from "@/lib/analytics/duplicates";
import {
  aggregateTransactions,
  buildCategorySpend,
  buildMerchantSpend,
  DASHBOARD_TX_SELECT,
} from "@/lib/analytics/transactions-aggregator";
import type {
  AccountSummary,
  BalancePoint,
  CategorySpend,
  InstitutionSummary,
  MerchantSpend,
  MonthlyCashflow,
  PlaidItemSummary,
  TransactionSummary,
} from "@/lib/analytics/types";
import { getInvestmentDashboardData } from "@/lib/investments/analytics";
import type { InvestmentDashboardData } from "@/lib/investments/types";
import { TX_SOURCE_MANUAL_SWEEP } from "@/lib/cycles/types";
import { originalMoney } from "@/lib/fx/cad";
import { UNCATEGORIZED } from "@/lib/spending/category";
import { bankCategoryOf, isRefund } from "@/lib/spending/choices";
import { bucketWhere, categorizeForSpending, isFilterableBucket } from "@/lib/spending/classify";
import { categoryColor } from "@/lib/spending/color";

export type {
  AccountSummary,
  BalancePoint,
  CategorySpend,
  InstitutionSummary,
  MerchantSpend,
  MonthlyCashflow,
  PlaidItemSummary,
  TransactionSummary,
};

function emptyDashboardData(slug: string, investments: InvestmentDashboardData) {
  return {
    tenantSlug: slug,
    hasTenant: false,
    totals: {
      accountCount: 0,
      transactionCount: 0,
      currentBalance: investments.summary.portfolioCAD,
      cashBalance: 0,
      investmentBalance: investments.summary.portfolioCAD,
      totalAssets: investments.summary.portfolioCAD,
      totalLiabilities: 0,
      monthlySpend: 0,
      monthlyIncome: 0,
      netCashflow: 0,
    },
    deltas: {
      balance: null as number | null,
      income: null as number | null,
      spend: null as number | null,
      cashflow: null as number | null,
    },
    sparks: {
      balance: [] as number[],
      income: [] as number[],
      spend: [] as number[],
      cashflow: [] as number[],
    },
    insights: {
      avgDailySpend: 0,
      largestExpense: null as { name: string; amount: number; date: string } | null,
      subscriptionsTotal: 0,
      subscriptionsCount: 0,
      savingsRate: null as number | null,
      daysRemaining: 0,
      monthExpenseCount: 0,
      daysElapsed: 0,
      daysInMonth: 30,
    },
    institutions: [] as InstitutionSummary[],
    accounts: [] as AccountSummary[],
    plaidItems: [] as PlaidItemSummary[],
    recentTransactions: [] as TransactionSummary[],
    monthlyCashflow: [] as MonthlyCashflow[],
    categorySpend: [] as CategorySpend[],
    categorySpend30d: [] as CategorySpend[],
    categorySpendMTD: [] as CategorySpend[],
    categorySpend7d: [] as CategorySpend[],
    merchantSpend: [] as MerchantSpend[],
    balanceHistory: [] as BalancePoint[],
    investmentsHeldFlat: false,
    investments,
    ...monthLabels(appToday()),
  };
}

function monthLabels(today: Date) {
  const label = (day: Date) => formatUtcDay(day, { month: "short" });
  return {
    currentMonthLabel: label(today),
    previousMonthLabel: label(addUtcMonths(startOfUtcMonth(today), -1)),
  };
}

// Transaction dates are UTC calendar days, so every window is too (see app-day.ts).
function buildDateWindows(today: Date) {
  const currentMonthStart = startOfUtcMonth(today);
  const lastInstantBefore = (day: Date) => new Date(day.getTime() - 1);
  return {
    monthKeys: trailingMonthKeys(today, 6),
    sixMonthsAgo: addUtcMonths(currentMonthStart, -5),
    ninetyDaysAgo: addUtcDays(today, -90),
    thirtyDaysAgo: addUtcDays(today, -30),
    sevenDaysAgo: addUtcDays(today, -7),
    currentMonthStart,
    currentMonthEnd: lastInstantBefore(addUtcMonths(currentMonthStart, 1)),
    prevMonthStart: addUtcMonths(currentMonthStart, -1),
    prevMonthEnd: lastInstantBefore(currentMonthStart),
  };
}

/**
 * Daily portfolio values from the reconstructed performance series. Used only
 * when that reconstruction agrees with the brokerage's own total; otherwise the
 * chart would jump on its last day.
 */
async function loadInvestmentHistory(tenantId: string, since: Date): Promise<InvestmentHistory> {
  const summary = await prisma.portfolioPerformanceSummary.findFirst({
    where: { tenantId, terminalReconciled: true },
    orderBy: { asOf: "desc" },
    select: {
      inceptionDate: true,
      points: {
        where: { valueCad: { not: null }, date: { gte: addUtcDays(since, -10) } },
        orderBy: { date: "asc" },
        select: { date: true, valueCad: true },
      },
    },
  });
  if (!summary?.points.length) return null;
  return {
    inceptionDate: summary.inceptionDate ? toISODate(summary.inceptionDate) : null,
    points: summary.points.map((p) => ({
      date: toISODate(p.date),
      value: numberValue(p.valueCad),
    })),
  };
}

function computeNetTotals(
  plaidAccounts: { type: string; currentBalance: Prisma.Decimal | null }[]
) {
  const totalAssets = plaidAccounts
    .filter((a) => numberValue(a.currentBalance) > 0 && !isLiabilityType(a.type))
    .reduce((s, a) => s + numberValue(a.currentBalance), 0);
  const totalLiabilities = plaidAccounts
    .filter((a) => isLiabilityType(a.type) || numberValue(a.currentBalance) < 0)
    .reduce((s, a) => s + Math.abs(numberValue(a.currentBalance)), 0);
  return { totalAssets, totalLiabilities, currentBalance: totalAssets - totalLiabilities };
}

function buildInsights(input: {
  today: Date;
  monthlySpend: number;
  monthlyIncome: number;
  monthExpenseCount: number;
  subscriptionMerchants: Map<string, number>;
}) {
  const dayOfMonth = input.today.getUTCDate();
  const daysInMonth = daysInUtcMonth(input.today);
  const daysRemaining = Math.max(0, daysInMonth - dayOfMonth);
  const subscriptionsTotal = [...input.subscriptionMerchants.values()].reduce((s, v) => s + v, 0);
  return {
    avgDailySpend: dayOfMonth ? input.monthlySpend / dayOfMonth : 0,
    subscriptionsTotal,
    subscriptionsCount: input.subscriptionMerchants.size,
    savingsRate:
      input.monthlyIncome > 0
        ? ((input.monthlyIncome - input.monthlySpend) / input.monthlyIncome) * 100
        : null,
    daysRemaining,
    monthExpenseCount: input.monthExpenseCount,
    daysElapsed: dayOfMonth,
    daysInMonth,
  };
}

const inFlight = new Map<string, Promise<DashboardData>>();
export type DashboardData = Awaited<ReturnType<typeof loadDashboardData>>;

/**
 * Everything the dashboard shows. Concurrent callers for the same tenant share
 * one load: a single assistant question needs these numbers more than once. The day is
 * part of the key because two people in different timezones can be on different days.
 */
export function getDashboardData(tenantSlug: string): Promise<DashboardData> {
  const key = `${tenantSlug}:${toISODate(appToday())}`;
  const pending = inFlight.get(key);
  if (pending) return pending;
  const load = loadDashboardData(tenantSlug).finally(() => inFlight.delete(key));
  inFlight.set(key, load);
  return load;
}

async function loadDashboardData(tenantSlug: string) {
  const tenant = await prisma.tenant.findUnique({
    where: { slug: tenantSlug },
    include: {
      plaidAccounts: { orderBy: [{ type: "asc" }, { name: "asc" }] },
      plaidItems: {
        orderBy: { createdAt: "desc" },
        include: { accounts: { orderBy: [{ type: "asc" }, { name: "asc" }] } },
      },
    },
  });

  if (!tenant) return emptyDashboardData(tenantSlug, await getInvestmentDashboardData(undefined));

  const today = appToday();
  const windows = buildDateWindows(today);

  const [investments, snapTradeConnections, transactions, balanceSnapshots, investmentHistory] =
    await Promise.all([
      getInvestmentDashboardData(tenant.id),
      prisma.snapTradeConnection.findMany({
        where: { tenantId: tenant.id, disabled: false },
        select: { brokerageName: true },
      }),
      prisma.plaidTransaction.findMany({
        where: {
          tenantId: tenant.id,
          removed: false,
          date: { gte: windows.sixMonthsAgo },
          account: { is: { tracked: true } },
        },
        orderBy: { date: "desc" },
        select: DASHBOARD_TX_SELECT,
      }),
      prisma.balanceSnapshot.findMany({
        where: {
          tenantId: tenant.id,
          capturedAt: { gte: windows.sixMonthsAgo },
          account: { is: { tracked: true } },
        },
        select: { accountId: true, capturedAt: true, currentBalance: true },
        orderBy: { capturedAt: "asc" },
      }),
      loadInvestmentHistory(tenant.id, windows.sixMonthsAgo),
    ]);

  const duplicateAccountIds = findDuplicatePlaidAccountIds(
    tenant.plaidItems,
    snapTradeConnections.map((c) => c.brokerageName)
  );

  const recentTransactions: TransactionSummary[] = transactions.slice(0, 10).map((t) => {
    const cat = t.categoryPrimary ?? "Uncategorized";
    return {
      id: t.id,
      name: t.merchantName ?? t.name,
      rawName: t.name,
      amount: numberValue(t.amount),
      original: originalMoney(t, t.originalAmount),
      date: t.date.toISOString(),
      category: cat,
      categoryColor: categoryColor(t.categoryPrimary),
      account: t.account.name,
      pending: t.pending,
    };
  });

  const agg = aggregateTransactions(transactions, windows);

  const { history: balanceHistory, investmentsHeldFlat } = buildNetWorthHistory({
    snapshots: balanceSnapshots,
    accountTypes: new Map(tenant.plaidAccounts.map((a) => [a.id, a.type])),
    investments: investmentHistory,
    currentInvestmentValue: investments.summary.portfolioCAD,
    today,
  });

  const { totalAssets, totalLiabilities, currentBalance } = computeNetTotals(
    tenant.plaidAccounts.filter((a) => a.tracked)
  );

  const monthlySeries = windows.monthKeys.map((k) => agg.monthlyMap.get(k));
  const incomeSpark = monthlySeries.map((m) => m?.income ?? 0);
  const spendSpark = monthlySeries.map((m) => m?.spending ?? 0);
  const cashflowSpark = monthlySeries.map((m) => (m?.income ?? 0) - (m?.spending ?? 0));
  const balanceSparkSeries = buildBalanceSpark(balanceHistory);

  const balanceDelta = computeBalanceDelta(balanceHistory, today);

  const categorySpend = buildCategorySpend(agg.categoryMap);
  const categorySpend30d = buildCategorySpend(agg.categoryMap30);
  const categorySpendMTD = buildCategorySpend(agg.categoryMapMTD);
  const categorySpend7d = buildCategorySpend(agg.categoryMap7);
  const merchantSpend = buildMerchantSpend(agg.merchantMap);

  const accounts: AccountSummary[] = tenant.plaidAccounts.map((a) =>
    mapAccountSummary(a, duplicateAccountIds)
  );
  const plaidItems: PlaidItemSummary[] = tenant.plaidItems.map(mapPlaidItemSummary);
  const institutions: InstitutionSummary[] = tenant.plaidItems.map((item) =>
    mapInstitutionSummary(item, duplicateAccountIds)
  );

  const insights = buildInsights({
    today,
    monthlySpend: agg.monthlySpend,
    monthlyIncome: agg.monthlyIncome,
    monthExpenseCount: agg.monthExpenseCount,
    subscriptionMerchants: agg.subscriptionMerchants,
  });

  const cashBalance = currentBalance;
  const investmentBalance = investments.summary.portfolioCAD;
  const unifiedBalance = cashBalance + investmentBalance;

  return {
    tenantSlug,
    hasTenant: true,
    totals: {
      accountCount: tenant.plaidAccounts.length,
      transactionCount: transactions.length,
      currentBalance: unifiedBalance,
      cashBalance,
      investmentBalance,
      totalAssets: totalAssets + investmentBalance,
      totalLiabilities,
      monthlySpend: agg.monthlySpend,
      monthlyIncome: agg.monthlyIncome,
      netCashflow: agg.monthlyIncome - agg.monthlySpend,
    },
    deltas: {
      balance: balanceDelta,
      income: delta(agg.monthlyIncome, agg.prevMonthIncome),
      spend: delta(agg.monthlySpend, agg.prevMonthSpend),
      cashflow: delta(
        agg.monthlyIncome - agg.monthlySpend,
        agg.prevMonthIncome - agg.prevMonthSpend
      ),
    },
    sparks: {
      balance: balanceSparkSeries,
      income: incomeSpark,
      spend: spendSpark,
      cashflow: cashflowSpark,
    },
    insights: {
      ...insights,
      largestExpense: agg.largestExpense
        ? {
            name: agg.largestExpense.name,
            amount: agg.largestExpense.amount,
            date: agg.largestExpense.date,
          }
        : null,
    },
    institutions,
    accounts,
    plaidItems,
    recentTransactions,
    monthlyCashflow: [...agg.monthlyMap.values()],
    categorySpend,
    categorySpend30d,
    categorySpendMTD,
    categorySpend7d,
    merchantSpend,
    balanceHistory,
    investmentsHeldFlat,
    investments,
    ...monthLabels(today),
  };
}

export const TRANSACTIONS_PAGE_SIZE = 250;

export type TransactionQuery = {
  tenantSlug: string;
  q?: string;
  from?: string;
  to?: string;
  category?: string;
  account?: string;
  bucket?: string;
  pending?: string;
  amountMin?: string;
  amountMax?: string;
};

function parseAmount(value: string | undefined): number | null {
  const parsed = value ? Number.parseFloat(value) : Number.NaN;
  return Number.isFinite(parsed) ? Math.abs(parsed) : null;
}

/** Amount filters match the size of a transaction, whichever way money moved. */
function amountCondition(
  min: number | null,
  max: number | null
): Prisma.PlaidTransactionWhereInput {
  if (min === null && max === null) return {};
  const debit = { amount: { gte: min ?? 0, ...(max !== null ? { lte: max } : {}) } };
  const credit = { amount: { lte: -(min ?? 0), ...(max !== null ? { gte: -max } : {}) } };
  return { OR: [debit, credit] };
}

/**
 * Every filter runs in the database. Filtering a capped page in memory would
 * quietly miss matches older than the cap and miscount the total.
 */
function transactionWhere(
  tenantId: string,
  input: TransactionQuery
): Prisma.PlaidTransactionWhereInput {
  const conditions: Prisma.PlaidTransactionWhereInput[] = [
    amountCondition(parseAmount(input.amountMin), parseAmount(input.amountMax)),
  ];

  if (input.q) {
    const contains = { contains: input.q, mode: "insensitive" } as const;
    conditions.push({
      OR: [{ name: contains }, { merchantName: contains }, { categoryPrimary: contains }],
    });
  }
  if (input.bucket) {
    // An unknown bucket matches nothing rather than silently matching everything.
    conditions.push(isFilterableBucket(input.bucket) ? bucketWhere(input.bucket) : { id: "" });
  }
  if (input.category) {
    conditions.push({
      categoryPrimary: input.category === "Uncategorized" ? null : input.category,
    });
  }

  return {
    tenantId,
    removed: false,
    account: { is: { tracked: true, ...(input.account ? { name: input.account } : {}) } },
    ...(input.pending === "true" ? { pending: true } : {}),
    ...(input.pending === "false" ? { pending: false } : {}),
    ...(input.from || input.to
      ? {
          date: {
            gte: input.from ? new Date(`${input.from}T00:00:00.000Z`) : undefined,
            lte: input.to ? new Date(`${input.to}T23:59:59.999Z`) : undefined,
          },
        }
      : {}),
    AND: conditions,
  };
}

/**
 * What the Category and Account filters offer. Categories are those of everything the other
 * filters match, whichever page is showing, and picking one doesn't hide the rest.
 */
export async function getTransactionFilterOptions(input: TransactionQuery) {
  const tenant = await prisma.tenant.findUnique({ where: { slug: input.tenantSlug } });
  if (!tenant) return { categories: [], accounts: [] };

  const [categories, accounts] = await Promise.all([
    prisma.plaidTransaction.groupBy({
      by: ["categoryPrimary"],
      where: transactionWhere(tenant.id, { ...input, category: undefined }),
    }),
    prisma.plaidAccount.findMany({
      where: { tenantId: tenant.id, tracked: true },
      select: { name: true },
    }),
  ]);
  const sorted = (values: string[], picked?: string) =>
    [...new Set(picked ? [...values, picked] : values)].sort((a, b) => a.localeCompare(b));

  return {
    categories: sorted(
      categories.map((row) => row.categoryPrimary ?? UNCATEGORIZED),
      input.category
    ),
    accounts: sorted(
      accounts.map((account) => account.name),
      input.account
    ),
  };
}

const EMPTY_TRANSACTION_TOTALS = { sumAmount: 0, income: 0, spend: 0, excludedCount: 0 };

export async function getTransactionsForTenant(input: TransactionQuery & { page?: number }) {
  const tenant = await prisma.tenant.findUnique({ where: { slug: input.tenantSlug } });
  if (!tenant) return { rows: [], total: 0, page: 1, pageCount: 1, ...EMPTY_TRANSACTION_TOTALS };

  const where = transactionWhere(tenant.id, input);
  const inBucket = (bucket: Parameters<typeof bucketWhere>[0]) => ({
    AND: [where, bucketWhere(bucket)],
  });

  // Totals cover the whole filtered set, not just the page being shown.
  const [matched, spendAgg, incomeAgg, excludedCount] = await Promise.all([
    prisma.plaidTransaction.aggregate({ where, _count: { _all: true }, _sum: { amount: true } }),
    prisma.plaidTransaction.aggregate({ where: inBucket("spending"), _sum: { amount: true } }),
    prisma.plaidTransaction.aggregate({ where: inBucket("income"), _sum: { amount: true } }),
    prisma.plaidTransaction.count({
      where: {
        AND: [
          where,
          { OR: [bucketWhere("transfer"), bucketWhere("settlement"), bucketWhere("savings")] },
        ],
      },
    }),
  ]);

  const total = matched._count._all;
  const pageCount = Math.max(1, Math.ceil(total / TRANSACTIONS_PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.trunc(input.page ?? 1) || 1), pageCount);

  const transactions = await prisma.plaidTransaction.findMany({
    where,
    // `id` breaks ties so a row can't appear on two pages or on neither.
    orderBy: [{ date: "desc" }, { id: "desc" }],
    include: { account: { select: { name: true } } },
    omit: { raw: true },
    skip: (page - 1) * TRANSACTIONS_PAGE_SIZE,
    take: TRANSACTIONS_PAGE_SIZE,
  });

  const rows = transactions.map((t) => {
    const cat = t.categoryPrimary ?? UNCATEGORIZED;
    const bank = bankCategoryOf(t);
    return {
      id: t.id,
      name: t.merchantName ?? t.name,
      rawName: t.name,
      account: t.account.name,
      accountId: t.accountId,
      date: t.date.toISOString(),
      authorizedDate: t.authorizedDate?.toISOString(),
      amount: numberValue(t.amount),
      original: originalMoney(t, t.originalAmount),
      category: cat,
      categoryColor: categoryColor(t.categoryPrimary),
      detailedCategory: t.categoryDetailed,
      bankCategory: bank.primary === t.categoryPrimary ? null : (bank.primary ?? UNCATEGORIZED),
      byRule: t.categorySource === "rule",
      isRefund: isRefund(numberValue(t.amount), bank),
      /** Savings moves noted by hand are what they are. */
      canRecategorize: t.source !== TX_SOURCE_MANUAL_SWEEP,
      pending: t.pending,
      bucket: categorizeForSpending(t),
    };
  });

  return {
    rows,
    total,
    page,
    pageCount,
    sumAmount: numberValue(matched._sum.amount),
    income: Math.abs(numberValue(incomeAgg._sum.amount)),
    spend: numberValue(spendAgg._sum.amount),
    excludedCount,
  };
}
