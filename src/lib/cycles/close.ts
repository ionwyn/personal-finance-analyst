import { Prisma } from "@prisma/client";

import { appToday } from "@/lib/app-day";
import { prisma } from "@/lib/prisma";
import { alignPayCycles } from "@/lib/cycles/generate";
import type { PayRule } from "@/lib/cycles/pay-rule";
import { recomputeCycleTotals } from "@/lib/cycles/recomputeTotals";
import { computeCycleReservation, countPayments, stillNeeded } from "@/lib/cycles/reservation";

const DAY_MS = 24 * 60 * 60 * 1000;

type CycleSpan = { id: string; startDate: Date; endDate: Date };

/** Money in the bank and owed on cards when each cycle ended, from the last balance seen by then. */
async function getBalancesAtCycleEnds(tenantId: string, cycleIds: string[]) {
  const rows = await prisma.$queryRaw<
    { cycleId: string; chequing: Prisma.Decimal; cards: Prisma.Decimal }[]
  >`
    SELECT c."id" AS "cycleId",
      COALESCE(SUM(s."currentBalance") FILTER (WHERE a."type" = 'depository'), 0) AS "chequing",
      COALESCE(SUM(s."currentBalance") FILTER (WHERE a."type" = 'credit'), 0) AS "cards"
    FROM "PayCycle" c
    JOIN "PlaidAccount" a ON a."tenantId" = c."tenantId" AND a."tracked"
    JOIN LATERAL (
      SELECT "currentBalance" FROM "BalanceSnapshot"
      WHERE "accountId" = a."id" AND "capturedAt" < c."endDate" + interval '1 day'
      ORDER BY "capturedAt" DESC LIMIT 1
    ) s ON s."currentBalance" IS NOT NULL
    WHERE c."tenantId" = ${tenantId} AND c."id" = ANY(${cycleIds})
    GROUP BY c."id"`;
  return new Map(rows.map((row) => [row.cycleId, row]));
}

/** What was still needed for bills when each cycle ended, worked out as on the Pay Cycles page. */
async function getUnpaidBills(tenantId: string, cycles: CycleSpan[], rule: PayRule) {
  const inCycles = { tenantId, cycleId: { in: cycles.map((cycle) => cycle.id) } };
  const [bills, transactions, settlements] = await Promise.all([
    prisma.recurringExpense.findMany({ where: { tenantId, active: true, confirmed: true } }),
    prisma.plaidTransaction.findMany({
      where: { ...inCycles, removed: false, supersededById: null, amount: { gt: 0 } },
      select: { cycleId: true, name: true, merchantName: true },
    }),
    prisma.committedSettlement.findMany({
      where: inCycles,
      select: { cycleId: true, recurringExpenseId: true },
    }),
  ]);

  return (cycle: CycleSpan) => {
    const seen = transactions.filter((tx) => tx.cycleId === cycle.id);
    const settled = settlements.filter((row) => row.cycleId === cycle.id);
    return bills
      .filter((bill) => !settled.some((row) => row.recurringExpenseId === bill.id))
      .map((bill) =>
        stillNeeded(
          computeCycleReservation(bill, cycle, rule),
          countPayments(bill.merchantPattern, seen)
        )
      )
      .reduce((sum, bill) => sum.add(bill.amount), new Prisma.Decimal(0));
  };
}

/**
 * How far back already-closed cycles are re-checked. Plaid can modify or
 * remove transactions for roughly two weeks after they post; 35 days covers
 * two more weeks and a bit beyond that. Cycles older than the window keep
 * their stored carryover instead of being recomputed on every page render.
 */
const RECHECK_WINDOW_DAYS = 35;

/**
 * Close any cycles that ended before the calendar day `now`, computing carryover as:
 *
 *   carryover = chequing_balance_at_cycle_end
 *             − cc_balance_at_cycle_end
 *             − bills_still_unpaid
 *
 * Using real balance snapshots avoids the accounting-identity approach which
 * inflated carryover by ignoring unclassified outbound transfers.
 * Unclosed cycles are always processed; closed cycles are recalculated only
 * while they end inside RECHECK_WINDOW_DAYS so late syncs stay correct
 * without recomputing the entire history on every call.
 */
export async function closeOverdueCycles(
  tenantId: string,
  now: Date = appToday()
): Promise<number> {
  const rule = await alignPayCycles(tenantId);
  const recheckCutoff = new Date(now.getTime() - RECHECK_WINDOW_DAYS * DAY_MS);
  const overdue = await prisma.payCycle.findMany({
    where: {
      tenantId,
      endDate: { lt: now },
      OR: [{ closedAt: null }, { endDate: { gte: recheckCutoff } }],
    },
    orderBy: { startDate: "asc" },
    select: { id: true, startDate: true, endDate: true, carryover: true, closedAt: true },
  });

  if (!overdue.length) return 0;

  const ids = overdue.map((cycle) => cycle.id);
  await recomputeCycleTotals(tenantId, ids);
  const [balances, unpaidBills] = await Promise.all([
    getBalancesAtCycleEnds(tenantId, ids),
    getUnpaidBills(tenantId, overdue, rule),
  ]);

  let closed = 0;
  for (const cycle of overdue) {
    const balance = balances.get(cycle.id);
    const carryover = balance
      ? balance.chequing.sub(balance.cards).sub(unpaidBills(cycle)).toDecimalPlaces(2)
      : null;
    const same = carryover ? Boolean(cycle.carryover?.equals(carryover)) : cycle.carryover === null;
    if (same && cycle.closedAt) continue;

    await prisma.payCycle.updateMany({
      where: { id: cycle.id },
      data: { carryover, closedAt: cycle.closedAt ?? now },
    });
    if (!cycle.closedAt) closed += 1;
  }

  return closed;
}
