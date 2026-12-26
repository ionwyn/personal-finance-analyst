import { prisma } from "@/lib/prisma";

import type { ClassifyContext } from "@/lib/cycles/classify";

export async function loadClassifyContext(tenantId: string): Promise<ClassifyContext> {
  const [savingsDestinations, settlementPatterns, incomeSources, settings] = await Promise.all([
    prisma.savingsDestination.findMany({
      where: { tenantId, active: true },
      select: { id: true, matchPattern: true, active: true },
    }),
    prisma.settlementPattern.findMany({
      where: { tenantId, active: true },
      select: { id: true, matchPattern: true, active: true },
    }),
    prisma.incomeSource.findMany({
      where: { tenantId, active: true },
      select: { id: true, matchPattern: true, active: true },
    }),
    prisma.userSettings.findUnique({ where: { tenantId } }),
  ]);

  return {
    savingsDestinations,
    settlementPatterns,
    incomeSources,
    employerMerchantPattern: settings?.employerMerchantPattern ?? null,
  };
}
