import { Prisma } from "@prisma/client";

import { appToday } from "@/lib/app-day";
import { prisma } from "@/lib/prisma";
import { closeOverdueCycles } from "@/lib/cycles/close";
import { computeSafeToSweep, type SafeToSweepResult } from "@/lib/cycles/safeToSweep";
import { loadBillPayments } from "@/lib/cycles/paid-bills";
import { computeCycleReservation, stillNeeded } from "@/lib/cycles/reservation";
import { ensureCycleForDate } from "@/lib/cycles/generate";
import { hasPayday, payRuleFrom } from "@/lib/cycles/pay-rule";
import {
  findPreviousCycleId,
  getSpendingBreakdown,
  type SpendingBreakdownData,
} from "@/lib/cycles/getSpendingBreakdown";
import { SPENDING_FILTER } from "@/lib/spending/classify";

export type CommittedStatus = "debited" | "accrued" | "upcoming" | "paid";

export type CommittedItem = {
  id: string;
  name: string;
  amount: Prisma.Decimal;
  /** What it comes to per cycle on average. Only shown, never used in the sums. */
  accrualPerCycle: Prisma.Decimal;
  /**
   * Set aside this cycle: a growing share, or all of it in the cycle it's due. Nothing for what
   * was already paid before the cycle started.
   */
  reserved: Prisma.Decimal;
  /** The part of that still to be paid. Zero once it's settled. */
  outstanding: Prisma.Decimal;
  frequency: string;
  status: CommittedStatus;
  /** True when the item no longer accrues this cycle: auto-debited or manually settled. */
  settled: boolean;
  /** It was due this cycle, and no payment has shown up. */
  late: boolean;
  /** The next occurrence this cycle is accruing toward / settling, if known. */
  dueDate: Date | null;
  /** For a manual "Paid" settlement: the recorded method (e.g. "e-transfer", "cash"). */
  settledMethod: string | null;
  /** The transaction covering this item: auto-matched, manually linked, or null (cash/cheque). */
  matchedTransactionId: string | null;
  /** Whether an auto-match merchantPattern is already configured (drives the rule nudge). */
  hasPattern: boolean;
  /**
   * Live Plaid-derived suggestions for a linked stream (suggest, don't auto-apply).
   * Present only when the stream's predicted next date / average amount diverges
   * from the stored expense. The UI surfaces these as "Apply" nudges.
   */
  plaidSuggestion?: {
    /** ISO date (YYYY-MM-DD) from Plaid's predicted next date, when it differs from nextDueDate. */
    nextDueDate?: string;
    /** Plaid's average amount, when it differs from the stored amount. */
    amount?: number;
  };
};

export type CurrentCycleData = {
  cycle: {
    id: string;
    startDate: Date;
    endDate: Date;
    incomeReceived: Prisma.Decimal | null;
    fixedSavingsPull: Prisma.Decimal | null;
    sweptAmount: Prisma.Decimal | null;
    creditCardPaymentDate: Date | null;
    notes: string | null;
  };
  daysRemaining: number;
  committed: CommittedItem[];
  committedTotalAccrued: Prisma.Decimal;
  spentSoFar: Prisma.Decimal;
  pendingSum: Prisma.Decimal;
  pendingCount: number;
  lastCycleCarryover: Prisma.Decimal | null;
  /** Without a bank account there is no balance to work from, so `safeToSweep` is all zeros. */
  hasBankAccount: boolean;
  chequingBalance: Prisma.Decimal;
  creditCardBalance: Prisma.Decimal;
  sweepBuffer: Prisma.Decimal;
  safeToSweep: SafeToSweepResult;
  settingsConfigured: boolean;
  breakdown: SpendingBreakdownData;
};

const DAY_MS = 24 * 60 * 60 * 1000;

export function startOfUtcDay(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function dayOfMonthInCycle(
  start: Date,
  end: Date,
  dayOfMonth: number | null | undefined
): Date | null {
  if (!dayOfMonth) return null;
  const startYM = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
  const endYM = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1));
  for (
    let cursor = startYM;
    cursor <= endYM;
    cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1))
  ) {
    const year = cursor.getUTCFullYear();
    const month = cursor.getUTCMonth();
    const lastOfMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const day = Math.min(dayOfMonth, lastOfMonth);
    const candidate = new Date(Date.UTC(year, month, day));
    if (candidate >= startOfUtcDay(start) && candidate <= startOfUtcDay(end)) {
      return candidate;
    }
  }
  return null;
}

export async function getCurrentCycleData(
  tenantId: string,
  now: Date = appToday()
): Promise<CurrentCycleData | null> {
  await closeOverdueCycles(tenantId, now);

  const cycle = await ensureCycleForDate(tenantId, now);

  // Everything below depends only on tenantId + the resolved cycle, so the
  // reads run in parallel.
  const [
    settings,
    accounts,
    expenseAgg,
    pendingAgg,
    recurring,
    paymentsIn,
    settlements,
    lastClosedCycle,
    previousCycleId,
  ] = await Promise.all([
    prisma.userSettings.findUnique({ where: { tenantId } }),
    prisma.plaidAccount.findMany({
      where: { tenantId, tracked: true },
      select: { id: true, type: true, subtype: true, currentBalance: true },
    }),
    prisma.plaidTransaction.aggregate({
      where: { ...SPENDING_FILTER, tenantId, cycleId: cycle.id },
      _sum: { amount: true },
    }),
    prisma.plaidTransaction.aggregate({
      where: { ...SPENDING_FILTER, tenantId, cycleId: cycle.id, pending: true },
      _sum: { amount: true },
      _count: { _all: true },
    }),
    prisma.recurringExpense.findMany({
      where: { tenantId, active: true, confirmed: true },
      select: {
        id: true,
        name: true,
        merchantPattern: true,
        amount: true,
        accrualPerCycle: true,
        frequency: true,
        nextDueDate: true,
        createdAt: true,
        plaidStreamId: true,
      },
    }),
    loadBillPayments(tenantId, cycle.startDate, cycle.endDate),
    // Manual settlements recorded for this cycle (one per recurring expense).
    // A row means the user settled it: linked to a transaction or "Paid" (cash/cheque).
    prisma.committedSettlement.findMany({
      where: { tenantId, cycleId: cycle.id },
      select: { recurringExpenseId: true, transactionId: true, method: true },
    }),
    prisma.payCycle.findFirst({
      where: { tenantId, endDate: { lt: cycle.startDate }, closedAt: { not: null } },
      orderBy: { startDate: "desc" },
      select: { carryover: true },
    }),
    findPreviousCycleId(tenantId, cycle.startDate),
  ]);

  const rule = payRuleFrom(settings);
  const settingsConfigured = hasPayday(settings);
  const hasBankAccount = accounts.some((account) => account.type === "depository");

  let chequingBalance = new Prisma.Decimal(0);
  let creditCardBalance = new Prisma.Decimal(0);
  for (const acct of accounts) {
    const bal = acct.currentBalance ?? new Prisma.Decimal(0);
    if (acct.type === "depository") {
      chequingBalance = chequingBalance.add(bal);
    } else if (acct.type === "credit") {
      creditCardBalance = creditCardBalance.add(bal);
    }
  }

  const ccDate = dayOfMonthInCycle(
    cycle.startDate,
    cycle.endDate,
    settings?.ccPaymentDayOfMonth ?? null
  );

  const expenseAll = expenseAgg._sum.amount ?? new Prisma.Decimal(0);
  const pendingSum = pendingAgg._sum.amount ?? new Prisma.Decimal(0);
  const pendingCount = pendingAgg._count._all;

  // Linked Plaid streams for the "suggest, don't auto-apply" nudges (Plan C).
  // Read-only join against the locally-cached streams — no Plaid call here.
  const linkedStreamIds = recurring
    .map((r) => r.plaidStreamId)
    .filter((id): id is string => Boolean(id));
  const streamRows = linkedStreamIds.length
    ? await prisma.plaidRecurringStream.findMany({
        where: { tenantId, streamId: { in: linkedStreamIds } },
        select: { streamId: true, predictedNextDate: true, averageAmount: true },
      })
    : [];
  const streamByStreamId = new Map(streamRows.map((s) => [s.streamId, s]));

  const settlementByExpense = new Map(settlements.map((s) => [s.recurringExpenseId, s]));

  const today = startOfUtcDay(now);
  const cycleEnd = startOfUtcDay(cycle.endDate);

  const committed: CommittedItem[] = recurring.map((rec) => {
    const reservation = computeCycleReservation(rec, cycle, rule);
    const { paymentFor, inCycle, paidInCycle } = paymentsIn(rec, cycle, rule);
    // Paid before this cycle started, with money from the last one.
    const isPaidBefore = (due: Date) => {
      const payment = paymentFor(due);
      return payment !== null && payment.date < cycle.startDate;
    };
    const reserved = stillNeeded(reservation, isPaidBefore).amount;
    const hasPattern = Boolean(rec.merchantPattern);
    const manual = settlementByExpense.get(rec.id);

    // Plan C: compute live divergence between the stored expense and its linked
    // Plaid stream. Surfaced as an "Apply" nudge — never auto-applied.
    const linkedStream = rec.plaidStreamId ? streamByStreamId.get(rec.plaidStreamId) : undefined;
    let plaidSuggestion: { nextDueDate?: string; amount?: number } | undefined;
    if (linkedStream) {
      const suggestion: { nextDueDate?: string; amount?: number } = {};
      if (linkedStream.predictedNextDate) {
        const predicted = startOfUtcDay(linkedStream.predictedNextDate);
        const current = rec.nextDueDate ? startOfUtcDay(rec.nextDueDate).getTime() : null;
        if (predicted.getTime() !== current) {
          suggestion.nextDueDate = predicted.toISOString().slice(0, 10);
        }
      }
      const streamAmt = Number(linkedStream.averageAmount.toString());
      if (streamAmt > 0 && Math.abs(streamAmt - Number(rec.amount.toString())) >= 0.01) {
        suggestion.amount = Math.round(streamAmt * 100) / 100;
      }
      if (suggestion.nextDueDate !== undefined || suggestion.amount !== undefined) {
        plaidSuggestion = suggestion;
      }
    }

    // A manual settlement always wins: the user has asserted this is handled.
    if (manual) {
      return {
        id: rec.id,
        name: rec.name,
        amount: rec.amount,
        accrualPerCycle: rec.accrualPerCycle,
        reserved,
        outstanding: new Prisma.Decimal(0),
        frequency: rec.frequency,
        status: "paid",
        settled: true,
        late: false,
        dueDate: reservation.dueDate,
        settledMethod: manual.method,
        matchedTransactionId: manual.transactionId,
        hasPattern,
        ...(plaidSuggestion ? { plaidSuggestion } : {}),
      };
    }

    const needed = stillNeeded(reservation, (due) => paymentFor(due) !== null, paidInCycle);
    const { paidUp } = needed;
    const payment = (reservation.dueDate && paymentFor(reservation.dueDate)) ?? inCycle;
    const dueLater =
      reservation.dueDates.length > 0 && needed.nextDue !== null && needed.nextDue > today;
    const status: CommittedStatus = paidUp ? "debited" : dueLater ? "upcoming" : "accrued";

    return {
      id: rec.id,
      name: rec.name,
      amount: rec.amount,
      accrualPerCycle: rec.accrualPerCycle,
      reserved,
      outstanding: needed.amount,
      frequency: rec.frequency,
      status,
      settled: paidUp,
      late:
        !paidUp &&
        reservation.dueDates.length > 0 &&
        needed.nextDue !== null &&
        needed.nextDue < today,
      dueDate: needed.nextDue,
      settledMethod: null,
      matchedTransactionId: payment?.transactionId ?? null,
      hasPattern,
      ...(plaidSuggestion ? { plaidSuggestion } : {}),
    };
  });

  const unsettledAccruals = committed.reduce(
    (sum, c) => sum.add(c.outstanding),
    new Prisma.Decimal(0)
  );
  const committedTotalAccrued = committed.reduce(
    (sum, c) => sum.add(c.reserved),
    new Prisma.Decimal(0)
  );

  const sweepBuffer = settings?.sweepBuffer ?? new Prisma.Decimal(100);
  const lastCycleCarryover = lastClosedCycle?.carryover ?? null;

  const safeToSweep = computeSafeToSweep(
    hasBankAccount
      ? {
          chequingBalance,
          pendingExpenses: pendingSum,
          unsettledAccruals,
          creditCardBalance,
          sweepBuffer,
        }
      : { chequingBalance: 0 }
  );

  const daysRemaining = Math.max(0, Math.ceil((cycleEnd.getTime() - today.getTime()) / DAY_MS) + 1);

  const incomeReceivedNum = cycle.incomeReceived ? Number(cycle.incomeReceived.toString()) : 0;
  const fixedSavingsPullNum = cycle.fixedSavingsPull
    ? Number(cycle.fixedSavingsPull.toString())
    : 0;
  const committedAccrualsNum = Number(committedTotalAccrued.toString());
  const discretionaryBudget = Math.max(
    0,
    incomeReceivedNum - fixedSavingsPullNum - committedAccrualsNum
  );

  const breakdown = await getSpendingBreakdown(
    tenantId,
    cycle.id,
    previousCycleId,
    discretionaryBudget
  );

  return {
    cycle: {
      id: cycle.id,
      startDate: cycle.startDate,
      endDate: cycle.endDate,
      incomeReceived: cycle.incomeReceived,
      fixedSavingsPull: cycle.fixedSavingsPull,
      sweptAmount: cycle.sweptAmount,
      creditCardPaymentDate: ccDate,
      notes: cycle.notes,
    },
    daysRemaining,
    committed,
    committedTotalAccrued,
    spentSoFar: expenseAll,
    pendingSum,
    pendingCount,
    lastCycleCarryover,
    hasBankAccount,
    chequingBalance,
    creditCardBalance,
    sweepBuffer,
    safeToSweep,
    settingsConfigured,
    breakdown,
  };
}
