import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";

/**
 * Adds up income and automatic savings for some cycles. Money someone moved to savings
 * themselves is already in `sweptAmount`, so it's taken off here instead of counted twice.
 */
export async function recomputeCycleTotals(
  tenantId: string,
  cycleIds: string[],
  client: Prisma.TransactionClient = prisma
) {
  if (cycleIds.length === 0) return;
  const [cycles, sums] = await Promise.all([
    client.payCycle.findMany({ where: { tenantId, id: { in: cycleIds } } }),
    client.plaidTransaction.groupBy({
      by: ["cycleId", "txnType"],
      where: {
        tenantId,
        cycleId: { in: cycleIds },
        removed: false,
        supersededById: null,
        txnType: { in: ["income", "savings"] },
      },
      _sum: { amount: true },
    }),
  ]);

  const zero = new Prisma.Decimal(0);
  const total = (cycleId: string, txnType: string) =>
    sums.find((row) => row.cycleId === cycleId && row.txnType === txnType)?._sum.amount?.abs() ??
    zero;

  for (const cycle of cycles) {
    const incomeReceived = total(cycle.id, "income");
    const fixedSavingsPull = Prisma.Decimal.max(
      0,
      total(cycle.id, "savings").sub(cycle.sweptAmount ?? 0)
    );
    if (
      cycle.incomeReceived?.equals(incomeReceived) &&
      cycle.fixedSavingsPull?.equals(fixedSavingsPull)
    ) {
      continue;
    }
    // updateMany: the cycles can be redrawn while a sync is still adding up the old ones.
    await client.payCycle.updateMany({
      where: { id: cycle.id },
      data: { incomeReceived, fixedSavingsPull },
    });
  }
}
