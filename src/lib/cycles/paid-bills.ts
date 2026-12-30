import { addUtcDays, type ISODate, startOfUtcDay, toISODate } from "@/lib/calendar/dates";
import { cycleContaining, payRuleFrom } from "@/lib/cycles/pay-rule";
import { countPayments, matchPayments, occurrencesInRange } from "@/lib/cycles/reservation";
import { prisma } from "@/lib/prisma";

/** A pending payment has been made, but the bank hasn't taken it from the balance yet. */
export type BillPayment = "paid" | "pending";

type Bill = {
  id: string;
  merchantPattern: string | null;
  frequency: string;
  nextDueDate: Date | null;
};

/**
 * Which due dates are already paid, going by the same payments and settled bills as the Payday
 * page: those of the pay cycle `today` is in. It only reads, so it doesn't make a missing cycle.
 */
export async function getBillPayments(
  tenantId: string,
  today: Date
): Promise<(bill: Bill) => Map<ISODate, BillPayment>> {
  const settings = await prisma.userSettings.findUnique({ where: { tenantId } });
  const cycle = cycleContaining(payRuleFrom(settings), today);
  const [transactions, settlements] = await Promise.all([
    prisma.plaidTransaction.findMany({
      where: {
        tenantId,
        removed: false,
        supersededById: null,
        amount: { gt: 0 },
        date: { gte: cycle.startDate, lt: addUtcDays(cycle.endDate, 1) },
      },
      orderBy: { date: "asc" },
      select: { date: true, name: true, merchantName: true, pending: true },
    }),
    prisma.committedSettlement.findMany({
      where: { tenantId, cycle: { startDate: { lte: today }, endDate: { gte: today } } },
      select: {
        recurringExpenseId: true,
        createdAt: true,
        transaction: { select: { date: true, pending: true, removed: true } },
      },
    }),
  ]);
  const settled = new Map(settlements.map((row) => [row.recurringExpenseId, row]));
  // Payments that have gone through come first, so the pending one is for the latest due date.
  const seen = [
    ...transactions.filter((t) => !t.pending),
    ...transactions.filter((t) => t.pending),
  ];

  return (bill) => {
    const settlement = settled.get(bill.id);
    let payments: { date: Date; pending: boolean }[];
    if (settlement) {
      const { transaction, createdAt } = settlement;
      const payment = {
        date: startOfUtcDay(transaction?.date ?? createdAt),
        // Banks replace a pending row with a new one, and the old one stays pending forever.
        pending: transaction ? transaction.pending && !transaction.removed : false,
      };
      // Settling a bill covers every time it's due in the cycle.
      const times = occurrencesInRange(bill, cycle.startDate, cycle.endDate).length;
      payments = Array.from({ length: Math.max(1, times) }, () => payment);
    } else {
      payments = seen.filter((tx) => countPayments(bill.merchantPattern, [tx]) > 0);
    }

    const result = new Map<ISODate, BillPayment>();
    for (const { due, payment } of matchPayments(bill, cycle, payments)) {
      const date = toISODate(due);
      if (!result.has(date)) result.set(date, payment.pending ? "pending" : "paid");
    }
    return result;
  };
}
