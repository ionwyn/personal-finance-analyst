import { type PayCycle, Prisma } from "@prisma/client";

import { appToday } from "@/lib/app-day";
import { addUtcDays, startOfUtcDay } from "@/lib/calendar/dates";
import { computeAccrualPerCycle } from "@/lib/cycles/accrual";
import {
  cycleContaining,
  cyclesBetween,
  type PayRule,
  payRuleFrom,
  payRuleKey,
} from "@/lib/cycles/pay-rule";
import { recomputeCycleTotals } from "@/lib/cycles/recomputeTotals";
import { occurrencesInRange } from "@/lib/cycles/reservation";
import { seedCycleDefaultsForTenant } from "@/lib/cycles/seed";
import { type Frequency, TX_SOURCE_MANUAL_SWEEP } from "@/lib/cycles/types";
import { prisma } from "@/lib/prisma";

/** When this workspace is paid. */
export async function getPayRule(tenantId: string): Promise<PayRule> {
  return payRuleFrom(await prisma.userSettings.findUnique({ where: { tenantId } }));
}

/** The cycle that `date` falls in, made if it isn't there yet. */
export async function ensureCycleForDate(tenantId: string, date: Date): Promise<PayCycle> {
  const day = startOfUtcDay(date);
  const existing = await prisma.payCycle.findFirst({
    where: { tenantId, startDate: { lte: day }, endDate: { gte: day } },
  });
  if (existing) return existing;

  const { startDate, endDate } = cycleContaining(await getPayRule(tenantId), day);
  return prisma.payCycle.upsert({
    where: { tenantId_startDate: { tenantId, startDate } },
    update: { endDate },
    create: { tenantId, startDate, endDate },
  });
}

/** Today's cycle, after making sure all of them match the paydays in Settings. */
export async function getCurrentPayCycle(tenantId: string, today: Date): Promise<PayCycle> {
  await alignPayCycles(tenantId);
  return ensureCycleForDate(tenantId, today);
}

/**
 * Redraws every cycle when they were drawn for other paydays than the ones in Settings, and
 * does nothing otherwise. Transactions, savings notes, comments and bills marked as paid move
 * to the cycle their date now falls in. What was left at the end of a cycle is worked out
 * again by `closeOverdueCycles`.
 */
export async function alignPayCycles(tenantId: string): Promise<PayRule> {
  await seedCycleDefaultsForTenant(tenantId);
  const settings = await prisma.userSettings.findUnique({ where: { tenantId } });
  const rule = payRuleFrom(settings);
  if (settings?.cyclesDrawnFor === payRuleKey(rule)) return rule;

  for (let tries = 5; ; tries -= 1) {
    try {
      return await prisma.$transaction((tx) => redraw(tx, tenantId), {
        maxWait: 15_000,
        timeout: 60_000,
      });
    } catch (error) {
      // A sync running right now can add a cycle halfway through. Then this starts over.
      const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : null;
      if (tries <= 1 || (code !== "P2002" && code !== "P2034")) throw error;
    }
  }
}

async function redraw(tx: Prisma.TransactionClient, tenantId: string): Promise<PayRule> {
  // Two pages opened at once would otherwise both redraw. The second waits, then finds it done.
  await tx.$queryRaw`SELECT 1 FROM "UserSettings" WHERE "tenantId" = ${tenantId} FOR UPDATE`;
  const settings = await tx.userSettings.findUniqueOrThrow({ where: { tenantId } });
  const rule = payRuleFrom(settings);
  const key = payRuleKey(rule);
  if (settings.cyclesDrawnFor === key) return rule;

  const today = appToday();
  const [oldCycles, bills, dates, savingsNotes] = await Promise.all([
    tx.payCycle.findMany({
      where: { tenantId },
      orderBy: { startDate: "asc" },
      include: { settlements: { include: { transaction: { select: { date: true } } } } },
    }),
    tx.recurringExpense.findMany({ where: { tenantId } }),
    tx.plaidTransaction.aggregate({
      where: { tenantId },
      _min: { date: true },
      _max: { date: true },
    }),
    tx.plaidTransaction.findMany({
      where: { tenantId, source: TX_SOURCE_MANUAL_SWEEP, removed: false },
      select: { date: true, amount: true },
    }),
  ]);
  const used = oldCycles.filter((cycle) => cycle.notes || cycle.settlements.length > 0);

  // Transactions first: a sync that is saving one at the same moment also takes the
  // transaction before its cycle, so the two can't block each other.
  await tx.plaidTransaction.updateMany({
    where: { tenantId, cycleId: { not: null } },
    data: { cycleId: null },
  });
  await tx.payCycle.deleteMany({ where: { tenantId } });

  const from = earliest([today, dates._min.date, used[0]?.startDate]);
  const to = latest([today, dates._max.date]);
  const drawn = cyclesBetween(rule, from, to);
  const cycles = await tx.payCycle.createManyAndReturn({
    data: drawn.map((cycle) => {
      const covers = (date: Date) => date >= cycle.startDate && date <= cycle.endDate;
      const saved = savingsNotes.filter((note) => covers(note.date));
      // People write these when a cycle is about to end.
      const comments = used.filter((old) => old.notes && covers(earliest([old.endDate, today])));
      return {
        tenantId,
        ...cycle,
        sweptAmount: saved.length
          ? saved.reduce((sum, note) => sum.add(note.amount), new Prisma.Decimal(0))
          : null,
        notes: comments.map((old) => old.notes).join("\n") || null,
      };
    }),
  });

  await tx.$executeRaw`
    UPDATE "PlaidTransaction" t SET "cycleId" = c."id"
    FROM "PayCycle" c
    WHERE t."tenantId" = ${tenantId} AND c."tenantId" = ${tenantId}
      AND t."date" >= c."startDate" AND t."date" < c."endDate" + interval '1 day'`;

  const settlements = oldCycles.flatMap((cycle) =>
    cycle.settlements.map(({ transaction, ...settlement }) => ({
      ...settlement,
      cycle,
      paidOn: transaction?.date ?? settlement.createdAt,
    }))
  );
  await tx.committedSettlement.createMany({
    data: bills.flatMap((bill) =>
      moveSettlements(
        bill,
        settlements.filter((settlement) => settlement.recurringExpenseId === bill.id),
        cycles
      ).map(({ cycleId, settlement }) => ({
        tenantId,
        cycleId,
        recurringExpenseId: bill.id,
        transactionId: settlement.transactionId,
        method: settlement.method,
        createdAt: settlement.createdAt,
      }))
    ),
  });

  for (const bill of bills) {
    const accrualPerCycle = computeAccrualPerCycle(
      bill.amount,
      bill.frequency as Frequency,
      rule.frequency
    ).toDecimalPlaces(2);
    if (!accrualPerCycle.equals(bill.accrualPerCycle)) {
      await tx.recurringExpense.update({ where: { id: bill.id }, data: { accrualPerCycle } });
    }
  }

  await recomputeCycleTotals(
    tenantId,
    cycles.map((cycle) => cycle.id),
    tx
  );
  await tx.userSettings.update({ where: { tenantId }, data: { cyclesDrawnFor: key } });
  return rule;
}

type Span = { startDate: Date; endDate: Date };
type Settled = {
  cycle: Span;
  paidOn: Date;
  transactionId: string | null;
  method: string | null;
  createdAt: Date;
};

/** A payment this close to a due date was for that one, even if it came early or late. */
const EARLY_OR_LATE_DAYS = 14;

/**
 * Which new cycles a bill was already paid in. That's where it was due and every payment due
 * there was marked as paid: a cycle that also has an unpaid one still needs money for it.
 * Where it wasn't due, it goes by the day it was marked.
 */
export function moveSettlements<C extends Span & { id: string }>(
  bill: { nextDueDate: Date | null; frequency: string },
  settled: Settled[],
  cycles: C[]
): { cycleId: string; settlement: Settled }[] {
  const dueIn = (span: Span) => occurrencesInRange(bill, span.startDate, span.endDate);
  const paidFor = new Map<number, Settled>();
  const other: (Settled & { day: Date })[] = [];
  for (const settlement of settled) {
    const due = dueIn(settlement.cycle);
    for (const date of due) paidFor.set(date.getTime(), settlement);
    if (due.length > 0) continue;
    const { startDate, endDate } = settlement.cycle;
    const day = latest([startDate, earliest([endDate, startOfUtcDay(settlement.paidOn)])]);
    other.push({ ...settlement, day });
  }
  for (const settlement of other) {
    const distance = (due: Date) => Math.abs(due.getTime() - settlement.day.getTime());
    const [nearest] = dueIn({
      startDate: addUtcDays(settlement.day, -EARLY_OR_LATE_DAYS),
      endDate: addUtcDays(settlement.day, EARLY_OR_LATE_DAYS),
    }).sort((a, b) => distance(a) - distance(b));
    if (nearest && !paidFor.has(nearest.getTime())) paidFor.set(nearest.getTime(), settlement);
  }

  return cycles.flatMap((cycle) => {
    const due = dueIn(cycle).map((date) => paidFor.get(date.getTime()));
    const settlement =
      due.length > 0
        ? due.every(Boolean) && due[0]
        : other.find(({ day }) => day >= cycle.startDate && day <= cycle.endDate);
    return settlement ? [{ cycleId: cycle.id, settlement }] : [];
  });
}

const known = (dates: (Date | null | undefined)[]) =>
  dates.filter((date): date is Date => Boolean(date));
const earliest = (dates: (Date | null | undefined)[]) =>
  new Date(Math.min(...known(dates).map((date) => date.getTime())));
const latest = (dates: (Date | null | undefined)[]) =>
  new Date(Math.max(...known(dates).map((date) => date.getTime())));
