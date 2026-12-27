import { prisma } from "@/lib/prisma";

export const BACKUP_DATASETS = ["holdings", "rules", "backup"] as const;
export type BackupDataset = (typeof BACKUP_DATASETS)[number];

/**
 * Everything the user owns, as plain JSON. Credentials are left out: bank and
 * brokerage tokens are never exported, encrypted or not, and neither are the raw
 * provider payloads, which repeat the same data.
 */
export async function buildBackup(tenantId: string, dataset: BackupDataset) {
  const where = { tenantId };
  const data: Record<string, unknown> = {};

  if (dataset !== "rules") {
    const [accounts, positions, cash] = await Promise.all([
      prisma.snapTradeAccount.findMany({
        where,
        select: { id: true, name: true, institutionName: true, tracked: true },
      }),
      prisma.snapTradePosition.findMany({ where }),
      prisma.snapTradeCashBalance.findMany({ where }),
    ]);
    Object.assign(data, {
      investmentAccounts: accounts,
      investmentPositions: positions,
      investmentCash: cash,
    });
  }

  if (dataset !== "holdings") {
    const [
      savingsDestinations,
      settlementPatterns,
      incomeSources,
      recurringExpenses,
      customCategories,
      categoryRules,
    ] = await Promise.all([
      prisma.savingsDestination.findMany({ where }),
      prisma.settlementPattern.findMany({ where }),
      prisma.incomeSource.findMany({ where }),
      prisma.recurringExpense.findMany({ where }),
      prisma.customCategory.findMany({ where }),
      prisma.categoryRule.findMany({ where }),
    ]);
    Object.assign(data, {
      savingsDestinations,
      settlementPatterns,
      incomeSources,
      recurringExpenses,
      customCategories,
      categoryRules,
    });
  }

  if (dataset === "backup") {
    const [
      bankAccounts,
      transactions,
      balanceSnapshots,
      investmentActivity,
      budgets,
      savingsGoals,
      settings,
      debts,
      plan,
      watchlist,
      payCycles,
    ] = await Promise.all([
      prisma.plaidAccount.findMany({ where, omit: { plaidAccountId: true } }),
      prisma.plaidTransaction.findMany({
        where: { ...where, removed: false },
        omit: { raw: true },
        orderBy: { date: "asc" },
      }),
      prisma.balanceSnapshot.findMany({
        where,
        omit: { raw: true },
        orderBy: { capturedAt: "asc" },
      }),
      prisma.snapTradeActivity.findMany({ where, omit: { raw: true } }),
      prisma.budget.findMany({ where }),
      prisma.savingsGoal.findMany({ where }),
      prisma.userSettings.findUnique({ where }),
      prisma.debt.findMany({ where }),
      prisma.financialPlan.findUnique({ where }),
      prisma.watchlistItem.findMany({ where }),
      prisma.payCycle.findMany({ where, orderBy: { startDate: "asc" } }),
    ]);
    Object.assign(data, {
      bankAccounts,
      transactions,
      balanceSnapshots,
      investmentActivity,
      budgets,
      savingsGoals,
      settings,
      debts,
      plan,
      watchlist,
      payCycles,
    });
  }

  return { format: "finance-export", version: 1, dataset, exportedAt: new Date(), data };
}
