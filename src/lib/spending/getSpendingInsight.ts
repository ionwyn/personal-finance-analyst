import type { Prisma } from "@prisma/client";

import {
  appToday,
  endExclusive,
  formatUtcDay,
  startOfUtcMonth,
  startOfUtcYear,
} from "@/lib/app-day";
import { addUtcMonths } from "@/lib/calendar/dates";
import { prisma } from "@/lib/prisma";
import { formatCategoryName, formatDetailedCategory } from "@/lib/spending/category";
import { categoryColor } from "@/lib/spending/color";
import { incomeWhere, spendingWhere } from "@/lib/spending/classify";

export type Period = "MTD" | "YTD";

export type DetailedRow = {
  name: string;
  detailedRaw: string;
  amount: number;
  prevAmount: number;
};

export type CategoryRow = {
  primary: string;
  primaryRaw: string;
  amount: number;
  prevAmount: number;
  pctOfIncome: number;
  color: string;
  detailed: DetailedRow[];
};

export type SpendingInsightData = {
  period: Period;
  periodLabel: string;
  prevPeriodLabel: string;
  rangeStart: Date;
  rangeEnd: Date;
  prevRangeStart: Date;
  prevRangeEnd: Date;
  totalSpending: number;
  prevTotalSpending: number;
  totalIncome: number;
  prevTotalIncome: number;
  categories: CategoryRow[];
};

function num(value: Prisma.Decimal | number | null | undefined): number {
  if (value == null) return 0;
  return typeof value === "number" ? value : Number(value.toString());
}

// Range ends are exclusive, so each one is the day after the last day included.
function computeRanges(period: Period, today: Date) {
  const month = (day: Date) => formatUtcDay(day, { month: "long", year: "numeric" });

  if (period === "MTD") {
    const samePointLastMonth = addUtcMonths(today, -1);
    return {
      rangeStart: startOfUtcMonth(today),
      rangeEnd: endExclusive(today),
      prevRangeStart: startOfUtcMonth(samePointLastMonth),
      prevRangeEnd: endExclusive(samePointLastMonth),
      periodLabel: month(today),
      prevPeriodLabel: month(samePointLastMonth),
    };
  }

  const samePointLastYear = addUtcMonths(today, -12);
  return {
    rangeStart: startOfUtcYear(today),
    rangeEnd: endExclusive(today),
    prevRangeStart: startOfUtcYear(samePointLastYear),
    prevRangeEnd: endExclusive(samePointLastYear),
    periodLabel: `${today.getUTCFullYear()} YTD`,
    prevPeriodLabel: `${samePointLastYear.getUTCFullYear()} YTD (to ${formatUtcDay(samePointLastYear, { month: "short", day: "numeric" })})`,
  };
}

async function spendByPrimary(tenantId: string, gte: Date, lt: Date) {
  const rows = await prisma.plaidTransaction.groupBy({
    by: ["categoryPrimary"],
    where: spendingWhere(tenantId, gte, lt),
    _sum: { amount: true },
  });
  const map = new Map<string | null, number>();
  for (const r of rows) {
    map.set(r.categoryPrimary, Math.max(0, num(r._sum.amount)));
  }
  return map;
}

async function spendByDetailed(tenantId: string, gte: Date, lt: Date) {
  const rows = await prisma.plaidTransaction.groupBy({
    by: ["categoryPrimary", "categoryDetailed"],
    where: spendingWhere(tenantId, gte, lt),
    _sum: { amount: true },
  });
  const map = new Map<string | null, Map<string | null, number>>();
  for (const r of rows) {
    const inner = map.get(r.categoryPrimary) ?? new Map<string | null, number>();
    inner.set(r.categoryDetailed, Math.max(0, num(r._sum.amount)));
    map.set(r.categoryPrimary, inner);
  }
  return map;
}

async function incomeTotal(tenantId: string, gte: Date, lt: Date) {
  const agg = await prisma.plaidTransaction.aggregate({
    where: incomeWhere(tenantId, gte, lt),
    _sum: { amount: true },
  });
  // credits are negative — flip the sign to get a positive income total
  return Math.max(0, -num(agg._sum.amount));
}

export async function getSpendingInsight(
  tenantId: string,
  period: Period,
  today: Date = appToday()
): Promise<SpendingInsightData> {
  const ranges = computeRanges(period, today);

  const [currentPrimary, prevPrimary, currentDetailed, prevDetailed, totalIncome, prevTotalIncome] =
    await Promise.all([
      spendByPrimary(tenantId, ranges.rangeStart, ranges.rangeEnd),
      spendByPrimary(tenantId, ranges.prevRangeStart, ranges.prevRangeEnd),
      spendByDetailed(tenantId, ranges.rangeStart, ranges.rangeEnd),
      spendByDetailed(tenantId, ranges.prevRangeStart, ranges.prevRangeEnd),
      incomeTotal(tenantId, ranges.rangeStart, ranges.rangeEnd),
      incomeTotal(tenantId, ranges.prevRangeStart, ranges.prevRangeEnd),
    ]);

  const totalSpending = [...currentPrimary.values()].reduce((s, v) => s + v, 0);
  const prevTotalSpending = [...prevPrimary.values()].reduce((s, v) => s + v, 0);

  const primaryKeys = new Set<string | null>([...currentPrimary.keys(), ...prevPrimary.keys()]);

  const categories: CategoryRow[] = [];
  for (const key of primaryKeys) {
    const amount = currentPrimary.get(key) ?? 0;
    const prevAmount = prevPrimary.get(key) ?? 0;
    if (amount <= 0 && prevAmount <= 0) continue;

    const primaryName = formatCategoryName(key);
    const currentInner = currentDetailed.get(key);
    const prevInner = prevDetailed.get(key);
    const detailedKeys = new Set<string | null>([
      ...(currentInner?.keys() ?? []),
      ...(prevInner?.keys() ?? []),
    ]);

    const detailed: DetailedRow[] = [];
    for (const dKey of detailedKeys) {
      const dAmount = currentInner?.get(dKey) ?? 0;
      const dPrev = prevInner?.get(dKey) ?? 0;
      if (dAmount <= 0 && dPrev <= 0) continue;
      detailed.push({
        name: dKey ? formatDetailedCategory(key, dKey) : "Everything else",
        detailedRaw: dKey ?? "",
        amount: dAmount,
        prevAmount: dPrev,
      });
    }
    // One line that says nothing new, such as in someone's own category, isn't a breakdown.
    if (detailed.length === 1 && !detailed[0].detailedRaw) detailed.length = 0;
    detailed.sort((a, b) => b.amount - a.amount);

    categories.push({
      primary: primaryName,
      primaryRaw: key ?? "",
      amount,
      prevAmount,
      pctOfIncome: totalIncome > 0 ? (amount / totalIncome) * 100 : 0,
      color: categoryColor(key),
      detailed,
    });
  }

  categories.sort((a, b) => b.amount - a.amount);

  return {
    period,
    periodLabel: ranges.periodLabel,
    prevPeriodLabel: ranges.prevPeriodLabel,
    rangeStart: ranges.rangeStart,
    rangeEnd: ranges.rangeEnd,
    prevRangeStart: ranges.prevRangeStart,
    prevRangeEnd: ranges.prevRangeEnd,
    totalSpending,
    prevTotalSpending,
    totalIncome,
    prevTotalIncome,
    categories,
  };
}
