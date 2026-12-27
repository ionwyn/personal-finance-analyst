import type { Prisma } from "@prisma/client";

import { appToday, endExclusive, formatUtcDay, startOfUtcMonth } from "@/lib/app-day";
import { allocateSavings } from "@/lib/budgets/allocate";
import { addUtcMonths } from "@/lib/calendar/dates";
import { prisma } from "@/lib/prisma";
import { formatCategoryName } from "@/lib/spending/category";
import { categorizeForSpending, spendingWhere } from "@/lib/spending/classify";
import { listCategories } from "@/lib/spending/recategorize";
import { categoryColor, hashColor } from "@/lib/spending/color";

export type BudgetStatus = "under" | "warn" | "over";

export type BudgetProgress = {
  id: string;
  categoryPrimary: string;
  categoryLabel: string;
  color: string;
  cap: number;
  spent: number;
  remaining: number;
  pct: number;
  status: BudgetStatus;
};

export type GoalProgress = {
  id: string;
  name: string;
  target: number;
  saved: number;
  remaining: number;
  pct: number;
  reached: boolean;
  color: string;
  startDate: string | null;
  targetDate: string | null;
  savingsDestinationId: string | null;
  destinationLabel: string | null;
  /** Other goals that fill up from the same place. */
  sharedWith: string[];
  manualAmount: number;
  tracked: boolean;
};

export type CategoryOption = { raw: string; label: string };

export type BudgetGoalData = {
  monthLabel: string;
  warnPct: number;
  alarmPct: number;
  budgets: BudgetProgress[];
  goals: GoalProgress[];
  totalCap: number;
  totalSpent: number;
  /** What they spend in, plus their own categories, without a limit yet (for the add picker). */
  availableCategories: CategoryOption[];
  /** Active savings destinations (for linking a goal). */
  destinations: { id: string; label: string }[];
};

function num(value: Prisma.Decimal | number | null | undefined): number {
  if (value == null) return 0;
  return typeof value === "number" ? value : Number(value.toString());
}

const MOVE = {
  name: true,
  merchantName: true,
  amount: true,
  date: true,
  accountId: true,
} satisfies Prisma.PlaidTransactionSelect;

/** Money that may have come back from the places in `patterns`. */
async function returnsFrom(tenantId: string, patterns: string[]) {
  if (patterns.length === 0) return [];
  const rows = await prisma.plaidTransaction.findMany({
    where: {
      tenantId,
      amount: { lt: 0 },
      removed: false,
      supersededById: null,
      OR: patterns.flatMap((contains) => [
        { name: { contains, mode: "insensitive" as const } },
        { merchantName: { contains, mode: "insensitive" as const } },
      ]),
    },
    select: {
      ...MOVE,
      txnType: true,
      categoryPrimary: true,
      categoryDetailed: true,
      categorySource: true,
      removed: true,
      supersededById: true,
    },
  });
  return rows.filter((row) => {
    const bucket = categorizeForSpending(row);
    // Income from there is new money. Spending someone picked themselves is a refund.
    return bucket !== "income" && (bucket !== "spending" || row.categorySource === "bank");
  });
}

export async function getBudgetGoalData(
  tenantId: string,
  now: Date = new Date()
): Promise<BudgetGoalData> {
  const today = appToday(now);
  const monthStart = startOfUtcMonth(today);
  const through = endExclusive(today);

  const [
    settings,
    budgets,
    goals,
    spendRows,
    recentSpendRows,
    savingsTxns,
    destinations,
    ownCategories,
  ] = await Promise.all([
    prisma.userSettings.findUnique({
      where: { tenantId },
      select: { budgetWarnPct: true, budgetAlarmPct: true },
    }),
    prisma.budget.findMany({
      where: { tenantId, active: true },
      orderBy: { categoryPrimary: "asc" },
    }),
    prisma.savingsGoal.findMany({
      where: { tenantId, active: true },
      include: {
        savingsDestination: { select: { matchPattern: true, label: true, accountName: true } },
      },
      orderBy: { name: "asc" },
    }),
    prisma.plaidTransaction.groupBy({
      by: ["categoryPrimary"],
      where: spendingWhere(tenantId, monthStart, through),
      _sum: { amount: true },
    }),
    // Categories the tenant has spent in over the last 6 months — for the add picker.
    prisma.plaidTransaction.groupBy({
      by: ["categoryPrimary"],
      where: spendingWhere(tenantId, addUtcMonths(today, -6), through),
      _sum: { amount: true },
    }),
    prisma.plaidTransaction.findMany({
      where: { tenantId, txnType: "savings", removed: false, supersededById: null },
      select: MOVE,
    }),
    prisma.savingsDestination.findMany({
      where: { tenantId, active: true },
      orderBy: [{ accountName: "asc" }],
      select: { id: true, label: true, accountName: true },
    }),
    listCategories(tenantId),
  ]);

  const warnPct = settings?.budgetWarnPct ?? 85;
  const alarmPct = settings?.budgetAlarmPct ?? 100;

  const spendByCategory = new Map<string, number>();
  for (const row of spendRows) {
    if (!row.categoryPrimary) continue;
    spendByCategory.set(row.categoryPrimary, Math.max(0, num(row._sum.amount)));
  }

  const budgetProgress: BudgetProgress[] = budgets.map((b) => {
    const cap = num(b.amount);
    const spent = spendByCategory.get(b.categoryPrimary) ?? 0;
    const pct = cap > 0 ? (spent / cap) * 100 : 0;
    const status: BudgetStatus = pct >= alarmPct ? "over" : pct >= warnPct ? "warn" : "under";
    return {
      id: b.id,
      categoryPrimary: b.categoryPrimary,
      categoryLabel: formatCategoryName(b.categoryPrimary),
      color: categoryColor(b.categoryPrimary),
      cap,
      spent,
      remaining: cap - spent,
      pct,
      status,
    };
  });

  const tracked = goals.flatMap((g) => {
    const pattern = g.savingsDestination?.matchPattern;
    return pattern
      ? {
          id: g.id,
          target: num(g.targetAmount),
          pattern,
          // Goals with no start date count everything ever saved there.
          startDate: g.startDate,
          targetDate: g.targetDate,
          createdAt: g.createdAt,
        }
      : [];
  });
  const returns = await returnsFrom(tenantId, [...new Set(tracked.map((g) => g.pattern))]);
  const savedFor = allocateSavings(
    tracked,
    [...savingsTxns, ...returns].map((tx) => ({
      text: `${tx.name} ${tx.merchantName ?? ""}`,
      accountId: tx.accountId,
      amount: num(tx.amount),
      date: tx.date,
    }))
  );

  const goalProgress: GoalProgress[] = goals.map((g) => {
    const target = num(g.targetAmount);
    const pattern = g.savingsDestination?.matchPattern ?? null;
    const saved = savedFor.get(g.id) ?? Math.max(0, num(g.manualAmount));
    const pct = target > 0 ? Math.min(100, (saved / target) * 100) : 0;
    return {
      id: g.id,
      name: g.name,
      target,
      saved,
      remaining: Math.max(0, target - saved),
      pct,
      reached: saved >= target && target > 0,
      color: hashColor(g.name),
      startDate: g.startDate ? g.startDate.toISOString() : null,
      targetDate: g.targetDate ? g.targetDate.toISOString() : null,
      savingsDestinationId: g.savingsDestinationId,
      destinationLabel: g.savingsDestination
        ? (g.savingsDestination.label ?? g.savingsDestination.accountName)
        : null,
      sharedWith: goals
        .filter((other) => other.id !== g.id && other.savingsDestinationId !== null)
        .filter((other) => other.savingsDestinationId === g.savingsDestinationId)
        .map((other) => other.name),
      manualAmount: Math.max(0, num(g.manualAmount)),
      tracked: Boolean(pattern),
    };
  });

  const budgeted = new Set(budgets.map((b) => b.categoryPrimary));
  const spentIn = recentSpendRows.flatMap((r) => r.categoryPrimary ?? []);
  const availableCategories: CategoryOption[] = [
    ...new Set([...spentIn, ...ownCategories.map((category) => category.name)]),
  ]
    .filter((raw) => !budgeted.has(raw))
    .map((raw) => ({ raw, label: formatCategoryName(raw) }))
    .sort((a, b) => a.label.localeCompare(b.label));

  return {
    monthLabel: formatUtcDay(today, { month: "long", year: "numeric" }),
    warnPct,
    alarmPct,
    budgets: budgetProgress,
    goals: goalProgress,
    totalCap: budgetProgress.reduce((s, b) => s + b.cap, 0),
    totalSpent: budgetProgress.reduce((s, b) => s + b.spent, 0),
    availableCategories,
    destinations: destinations.map((d) => ({ id: d.id, label: d.label ?? d.accountName })),
  };
}
