import type { Prisma } from "@prisma/client";

import { addUtcDays, startOfUtcDay } from "@/lib/calendar/dates";
import { getPayRule } from "@/lib/cycles/generate";
import { cycleContaining, cyclesBetween, type PayRule } from "@/lib/cycles/pay-rule";
import {
  countPayments,
  isAboutTheBill,
  matchPayments,
  occurrencesInRange,
  type Payment,
  type ReservationExpense,
} from "@/lib/cycles/reservation";
import { prisma } from "@/lib/prisma";

// Which bills are paid. Payday, Planning, the calculator and what's left at the end of a cycle
// all ask here, so they can't disagree.

export type BillPayment = Payment & {
  /** Null when someone marked it as paid without picking a transaction. */
  transactionId: string | null;
  /** It has been made, but the bank hasn't taken it from the balance yet. */
  pending: boolean;
};

export type BillPayments = {
  /** The payment that covers this due date, whichever cycle it was made in. */
  paymentFor: (due: Date) => BillPayment | null;
  /** The first payment seen in this cycle itself. */
  inCycle: BillPayment | null;
  /** True when a payment in this cycle settles a bill that isn't due in it. */
  paidInCycle: boolean;
};

type Bill = Pick<ReservationExpense, "nextDueDate" | "frequency"> & {
  id: string;
  merchantPattern: string | null;
  amount: Prisma.Decimal;
};

/** Enough earlier cycles to tell which of them a payment was for. */
const EARLIER_DAYS = 45;
/** The first of those cycles can have started this long before. */
const LONGEST_CYCLE_DAYS = 40;

/** Loads what was paid from `from` to `to`, to ask about any bill in any cycle between them. */
export async function loadBillPayments(tenantId: string, from: Date, to: Date) {
  const start = addUtcDays(from, -(EARLIER_DAYS + LONGEST_CYCLE_DAYS));
  const [transactions, settlements] = await Promise.all([
    // Broader than SPENDING_FILTER: loan payments (e.g. Affirm BNPL) are excluded from
    // spending stats but still count as paying a bill.
    prisma.plaidTransaction.findMany({
      where: {
        tenantId,
        removed: false,
        supersededById: null,
        amount: { gt: 0 },
        date: { gte: start, lt: addUtcDays(to, 1) },
      },
      orderBy: [{ date: "asc" }, { pending: "asc" }, { id: "asc" }],
      select: {
        id: true,
        date: true,
        amount: true,
        name: true,
        merchantName: true,
        pending: true,
      },
    }),
    prisma.committedSettlement.findMany({
      where: { tenantId, cycle: { endDate: { gte: start }, startDate: { lte: to } } },
      select: {
        recurringExpenseId: true,
        createdAt: true,
        cycle: { select: { startDate: true } },
        transaction: { select: { id: true, date: true, pending: true, removed: true } },
      },
    }),
  ]);

  const seen = new Map<string, BillPayment[]>();
  const paymentsOf = (bill: Bill) => {
    const known = seen.get(bill.id);
    if (known) return known;
    const payments = transactions
      .filter((tx) => countPayments(bill.merchantPattern, [tx]) > 0)
      .map(({ id, date, amount, pending }) => ({ transactionId: id, date, amount, pending }));
    seen.set(bill.id, payments);
    return payments;
  };

  return (bill: Bill, cycle: { startDate: Date; endDate: Date }, rule: PayRule): BillPayments => {
    const cycles = cyclesBetween(
      rule,
      addUtcDays(cycle.startDate, -EARLIER_DAYS),
      cycle.endDate
    ).map((span) => {
      const covers = (date: Date) => date >= span.startDate && date < addUtcDays(span.endDate, 1);
      const settlement = settlements.find(
        (row) => row.recurringExpenseId === bill.id && covers(row.cycle.startDate)
      );
      const tx = settlement?.transaction;
      return {
        ...span,
        payments: paymentsOf(bill).filter((payment) => covers(payment.date)),
        settled: settlement
          ? {
              transactionId: tx?.id ?? null,
              date: startOfUtcDay(tx?.date ?? settlement.createdAt),
              amount: bill.amount,
              // Banks replace a pending row with a new one, and the old one stays pending forever.
              pending: tx ? tx.pending && !tx.removed : false,
            }
          : null,
      };
    });
    const paid = matchPayments(bill, cycles);
    const { payments, settled } = cycles[cycles.length - 1];
    return {
      paymentFor: (due) => paid.get(due.getTime()) ?? null,
      inCycle: settled ?? payments[0] ?? null,
      paidInCycle:
        settled !== null ||
        payments.some((payment) => !bill.nextDueDate || isAboutTheBill(bill, payment)),
    };
  };
}

/** The same for the pay cycle that `today` is in. It only reads: it doesn't make that cycle. */
export async function getBillPayments(tenantId: string, today: Date) {
  const rule = await getPayRule(tenantId);
  const cycle = cycleContaining(rule, today);
  const payments = await loadBillPayments(tenantId, cycle.startDate, cycle.endDate);
  return (bill: Bill) => {
    const found = payments(bill, cycle, rule);
    return {
      ...found,
      /**
       * The due dates up to `to` that money still has to leave the balance for. The ones already
       * past in this cycle count too, for as long as Payday shows them as late. Once the money is
       * gone they don't, or it would be taken off twice.
       */
      stillToLeave: (to: Date) =>
        occurrencesInRange(bill, cycle.startDate, to).flatMap((due) => {
          const payment = found.paymentFor(due);
          return payment && !payment.pending ? [] : [{ due, pending: payment !== null }];
        }),
    };
  };
}
