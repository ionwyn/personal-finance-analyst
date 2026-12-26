import { prisma } from "@/lib/prisma";

const DEFAULT_SAVINGS_DESTINATIONS = [
  { accountName: "Wealthsimple", matchPattern: "WEALTHSIMPLE", label: "investing" },
];

const DEFAULT_SETTLEMENT_PATTERNS = [
  { label: "TD Visa payment", matchPattern: "TD VISA PAYMENT" },
  { label: "Credit card payment", matchPattern: "CREDIT CARD PAYMENT" },
  { label: "Remboursement (FR)", matchPattern: "REMBOURSEMENT" },
];

/** Starts someone off with a few rules, once, so the ones they delete stay deleted. */
export async function seedCycleDefaultsForTenant(tenantId: string) {
  const created = await prisma.userSettings.createMany({
    data: { tenantId },
    skipDuplicates: true,
  });
  if (created.count === 0) return;

  await prisma.savingsDestination.createMany({
    data: DEFAULT_SAVINGS_DESTINATIONS.map((destination) => ({ tenantId, ...destination })),
    skipDuplicates: true,
  });
  await prisma.settlementPattern.createMany({
    data: DEFAULT_SETTLEMENT_PATTERNS.map((pattern) => ({ tenantId, ...pattern })),
    skipDuplicates: true,
  });
}
