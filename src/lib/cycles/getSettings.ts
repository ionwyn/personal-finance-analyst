import { appToday } from "@/lib/app-day";
import { toISODate } from "@/lib/calendar/dates";
import { prisma } from "@/lib/prisma";
import { seedCycleDefaultsForTenant } from "@/lib/cycles/seed";
import { listCategories, loadCategoryRules } from "@/lib/spending/recategorize";

export type SettingsData = Awaited<ReturnType<typeof getSettingsData>>;

export async function getSettingsData(tenantId: string) {
  await seedCycleDefaultsForTenant(tenantId);

  const [
    settings,
    recurringExpenses,
    savingsDestinations,
    settlementPatterns,
    incomeSources,
    categories,
    categoryRules,
  ] = await Promise.all([
    prisma.userSettings.findUniqueOrThrow({ where: { tenantId } }),
    prisma.recurringExpense.findMany({
      where: { tenantId },
      orderBy: [{ active: "desc" }, { name: "asc" }],
    }),
    prisma.savingsDestination.findMany({
      where: { tenantId },
      orderBy: [{ active: "desc" }, { accountName: "asc" }],
    }),
    prisma.settlementPattern.findMany({
      where: { tenantId },
      orderBy: [{ active: "desc" }, { label: "asc" }],
    }),
    prisma.incomeSource.findMany({
      where: { tenantId },
      orderBy: [{ active: "desc" }, { label: "asc" }],
    }),
    listCategories(tenantId),
    loadCategoryRules(tenantId),
  ]);

  return {
    today: toISODate(appToday()),
    settings: {
      ...settings,
      defaultFixedSavings: settings.defaultFixedSavings
        ? Number(settings.defaultFixedSavings.toString())
        : null,
      sweepBuffer: Number(settings.sweepBuffer.toString()),
    },
    recurringExpenses: recurringExpenses.map((r) => ({
      ...r,
      amount: Number(r.amount.toString()),
      accrualPerCycle: Number(r.accrualPerCycle.toString()),
    })),
    savingsDestinations,
    settlementPatterns,
    incomeSources,
    categories,
    categoryRules,
  };
}
