import type { Prisma } from "@prisma/client";

import {
  appToday,
  daysInUtcMonth,
  endExclusive,
  formatUtcDay,
  startOfUtcMonth,
  trailingMonthKeys,
} from "@/lib/app-day";
import { addUtcDays, addUtcMonths, toISODate } from "@/lib/calendar/dates";
import { prisma } from "@/lib/prisma";
import {
  delta,
  isLiabilityType,
  numberValue,
  samePartOfLastMonth,
} from "@/lib/analytics/dashboard-helpers";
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
  sumOf,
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
    comparedWithLabel: samePartOfLastMonth(today).label,
    today: toISODate(today),
    /** Where each period begins, for links to its transactions. */
    since: {
      "7d": toISODate(addUtcDays(today, -7)),
      "30d": toISODate(addUtcDays(today, -30)),
      mtd: toISODate(startOfUtcMonth(today)),
    },
  };
}

// Transaction dates are UTC calendar days, so every window is too (see app-day.ts).
function buildDateWindows(today: Date) {
  const currentMonthStart = startOfUtcMonth(today);
  const lastInstantBefore = (day: Date) => new Date(day.getTime() - 1);
  const lastMonth = samePartOfLastMonth(today);
  return {
    monthKeys: trailingMonthKeys(today, 6),
    sixMonthsAgo: addUtcMonths(currentMonthStart, -5),
    ninetyDaysAgo: addUtcDays(today, -90),
    thirtyDaysAgo: addUtcDays(today, -30),
    sevenDaysAgo: addUtcDays(today, -7),
    currentMonthStart,
    currentMonthEnd: lastInstantBefore(addUtcMonths(currentMonthStart, 1)),
    prevMonthStart: lastMonth.start,
    prevMonthEnd: lastInstantBefore(endExclusive(lastMonth.end)),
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

function findTenant(slug: string) {
  return prisma.tenant.findUnique({
    where: { slug },
    include: {
      plaidAccounts: { orderBy: [{ type: "asc" }, { name: "asc" }] },
      plaidItems: {
        orderBy: { createdAt: "desc" },
        include: { accounts: { orderBy: [{ type: "asc" }, { name: "asc" }] } },
      },
      snapTradeConnections: { select: { brokerageName: true, disabled: true } },
      _count: { select: { snapTradePositions: true } },
    },
  });
}

type TenantWithBanks = NonNullable<Awaited<ReturnType<typeof findTenant>>>;
type DateWindows = ReturnType<typeof buildDateWindows>;

/** The linked banks and their accounts. */
function summarizeBanks(tenant: TenantWithBanks) {
  const duplicateAccountIds = findDuplicatePlaidAccountIds(
    tenant.plaidItems,
    tenant.snapTradeConnections.filter((c) => !c.disabled).map((c) => c.brokerageName)
  );
  return {
    accountCount: tenant.plaidAccounts.length,
    institutions: tenant.plaidItems.map((item) => mapInstitutionSummary(item, duplicateAccountIds)),
    accounts: tenant.plaidAccounts.map((a) => mapAccountSummary(a, duplicateAccountIds)),
    plaidItems: tenant.plaidItems.map(mapPlaidItemSummary),
    hasBrokerage: tenant.snapTradeConnections.length > 0,
    hasPositions: tenant._count.snapTradePositions > 0,
  };
}

/** Income, spending and everything else that comes from transactions. */
async function loadSpending(tenantId: string, today: Date, windows: DateWindows) {
  const transactions = await prisma.plaidTransaction.findMany({
    where: {
      tenantId,
      removed: false,
      date: { gte: windows.sixMonthsAgo },
      account: { is: { tracked: true } },
    },
    orderBy: { date: "desc" },
    select: DASHBOARD_TX_SELECT,
  });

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
  const monthlySeries = windows.monthKeys.map((k) => agg.monthlyMap.get(k));
  const { largestExpense } = agg;

  return {
    transactionCount: transactions.length,
    monthlySpend: agg.monthlySpend,
    monthlyIncome: agg.monthlyIncome,
    netCashflow: agg.monthlyIncome - agg.monthlySpend,
    deltas: {
      income: delta(agg.monthlyIncome, agg.prevMonthIncome),
      spend: delta(agg.monthlySpend, agg.prevMonthSpend),
      cashflow: delta(
        agg.monthlyIncome - agg.monthlySpend,
        agg.prevMonthIncome - agg.prevMonthSpend
      ),
    },
    sparks: {
      income: monthlySeries.map((m) => m?.income ?? 0),
      spend: monthlySeries.map((m) => m?.spending ?? 0),
      cashflow: monthlySeries.map((m) => (m?.income ?? 0) - (m?.spending ?? 0)),
    },
    insights: {
      ...buildInsights({
        today,
        monthlySpend: agg.monthlySpend,
        monthlyIncome: agg.monthlyIncome,
        monthExpenseCount: agg.monthExpenseCount,
        subscriptionMerchants: agg.subscriptionMerchants,
      }),
      largestExpense: largestExpense
        ? { name: largestExpense.name, amount: largestExpense.amount, date: largestExpense.date }
        : null,
    },
    recentTransactions,
    monthlyCashflow: [...agg.monthlyMap.values()],
    categorySpend: buildCategorySpend(agg.categoryMap),
    categorySpend30d: buildCategorySpend(agg.categoryMap30),
    categorySpendMTD: buildCategorySpend(agg.categoryMapMTD),
    categorySpend7d: buildCategorySpend(agg.categoryMap7),
    /** All of it, including the categories too small to be listed. */
    spentIn: {
      "7d": sumOf(agg.categoryMap7),
      "30d": sumOf(agg.categoryMap30),
      mtd: sumOf(agg.categoryMapMTD),
    },
    merchantSpend: buildMerchantSpend(agg.merchantMap),
  };
}

/** What everything adds up to, and how that changed. The only part that needs all the others' accounts. */
async function loadNetWorth(
  tenant: TenantWithBanks,
  today: Date,
  windows: DateWindows,
  investments: Promise<InvestmentDashboardData>
) {
  const [{ summary }, snapshots, investmentHistory] = await Promise.all([
    investments,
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

  const investmentBalance = summary.portfolioCAD;
  const { history, investmentsHeldFlat } = buildNetWorthHistory({
    snapshots,
    accountTypes: new Map(tenant.plaidAccounts.map((a) => [a.id, a.type])),
    investments: investmentHistory,
    currentInvestmentValue: investmentBalance,
    today,
  });
  const { totalAssets, totalLiabilities, currentBalance } = computeNetTotals(
    tenant.plaidAccounts.filter((a) => a.tracked)
  );

  return {
    currentBalance: currentBalance + investmentBalance,
    cashBalance: currentBalance,
    investmentBalance,
    totalAssets: totalAssets + investmentBalance,
    totalLiabilities,
    delta: computeBalanceDelta(history, today),
    spark: buildBalanceSpark(history),
    balanceHistory: history,
    investmentsHeldFlat,
  };
}

async function loadDashboardParts(tenantSlug: string) {
  const tenant = await findTenant(tenantSlug);
  if (!tenant) return null;

  const today = appToday();
  const windows = buildDateWindows(today);
  const investments = getInvestmentDashboardData(tenant.id);
  return {
    ...summarizeBanks(tenant),
    labels: monthLabels(today),
    spending: loadSpending(tenant.id, today, windows),
    investments,
    netWorth: loadNetWorth(tenant, today, windows, investments),
  };
}

export type DashboardParts = NonNullable<Awaited<ReturnType<typeof loadDashboardParts>>>;
export type DashboardLabels = DashboardParts["labels"];
export type DashboardSpending = Awaited<DashboardParts["spending"]>;
export type DashboardNetWorth = Awaited<DashboardParts["netWorth"]>;

const inFlight = new Map<string, ReturnType<typeof loadDashboardParts>>();

/**
 * The dashboard in the pieces it's shown in. The banks are there at once; the rest are promises that
 * load side by side, so the page can show each when it's ready. Null when there's no such workspace.
 *
 * Concurrent callers for the same tenant share one load: a single assistant question needs these
 * numbers more than once. The day is part of the key because two people in different timezones can
 * be on different days.
 */
export function getDashboardParts(tenantSlug: string) {
  const key = `${tenantSlug}:${toISODate(appToday())}`;
  const pending = inFlight.get(key);
  if (pending) return pending;
  const load = loadDashboardParts(tenantSlug);
  inFlight.set(key, load);
  // Waits for every piece, and so also stands in for whoever hasn't asked for one that fails.
  const settled = load.then(
    (parts) => parts && Promise.allSettled([parts.spending, parts.investments, parts.netWorth]),
    () => null
  );
  void settled.then(() => inFlight.delete(key));
  return load;
}

export type DashboardData = Awaited<ReturnType<typeof getDashboardData>>;

/** Everything the dashboard shows, once all of it is ready. */
export async function getDashboardData(tenantSlug: string) {
  const parts = await getDashboardParts(tenantSlug);
  if (!parts) return emptyDashboardData(tenantSlug, await getInvestmentDashboardData(undefined));

  const [spending, investments, netWorth] = await Promise.all([
    parts.spending,
    parts.investments,
    parts.netWorth,
  ]);

  return {
    tenantSlug,
    hasTenant: true,
    totals: {
      accountCount: parts.accountCount,
      transactionCount: spending.transactionCount,
      currentBalance: netWorth.currentBalance,
      cashBalance: netWorth.cashBalance,
      investmentBalance: netWorth.investmentBalance,
      totalAssets: netWorth.totalAssets,
      totalLiabilities: netWorth.totalLiabilities,
      monthlySpend: spending.monthlySpend,
      monthlyIncome: spending.monthlyIncome,
      netCashflow: spending.netCashflow,
    },
    deltas: { balance: netWorth.delta, ...spending.deltas },
    sparks: { balance: netWorth.spark, ...spending.sparks },
    insights: spending.insights,
    institutions: parts.institutions,
    accounts: parts.accounts,
    plaidItems: parts.plaidItems,
    recentTransactions: spending.recentTransactions,
    monthlyCashflow: spending.monthlyCashflow,
    categorySpend: spending.categorySpend,
    categorySpend30d: spending.categorySpend30d,
    categorySpendMTD: spending.categorySpendMTD,
    categorySpend7d: spending.categorySpend7d,
    merchantSpend: spending.merchantSpend,
    balanceHistory: netWorth.balanceHistory,
    investmentsHeldFlat: netWorth.investmentsHeldFlat,
    investments,
    ...parts.labels,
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

/** What was spent on each day (YYYY-MM-DD) by the transactions that match. */
export async function getSpentPerDay(input: TransactionQuery) {
  const perDay = new Map<string, number>();
  const tenant = await prisma.tenant.findUnique({ where: { slug: input.tenantSlug } });
  if (!tenant) return perDay;

  const rows = await prisma.plaidTransaction.groupBy({
    by: ["date"],
    where: { AND: [transactionWhere(tenant.id, input), bucketWhere("spending")] },
    _sum: { amount: true },
  });
  for (const row of rows) {
    const day = toISODate(row.date);
    perDay.set(day, (perDay.get(day) ?? 0) + numberValue(row._sum.amount));
  }
  return perDay;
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
