import { appToday } from "@/lib/app-day";
import { addUtcDays, fromISODate, toISODate } from "@/lib/calendar/dates";
import { billMatcher } from "@/lib/planning/bills";
import { prisma } from "@/lib/prisma";
import { buildRecap, type Recap, shiftMonth } from "@/lib/recap/recap";
import { formatCategoryName } from "@/lib/spending/category";
import { incomeWhere, spendingWhere } from "@/lib/spending/classify";

export type RecapData = {
  month: string;
  previousMonth: string | null;
  nextMonth: string | null;
  recap: Recap;
};

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export async function getRecapData(
  tenantId: string,
  requestedMonth: string | undefined,
  now: Date = new Date()
): Promise<RecapData> {
  const today = toISODate(appToday(now));
  const currentMonth = today.slice(0, 7);
  const valid = requestedMonth && MONTH.test(requestedMonth) && requestedMonth <= currentMonth;
  const month = valid ? requestedMonth : currentMonth;

  const monthStart = fromISODate(`${month}-01`);
  const monthEnd = fromISODate(`${shiftMonth(month, 1)}-01`);
  const end = new Date(Math.min(monthEnd.getTime(), addUtcDays(fromISODate(today), 1).getTime()));

  const [transactions, income, first, bills] = await Promise.all([
    prisma.plaidTransaction.findMany({
      where: spendingWhere(tenantId, fromISODate(`${shiftMonth(month, -3)}-01`), end),
      select: { date: true, amount: true, name: true, merchantName: true, categoryPrimary: true },
    }),
    prisma.plaidTransaction.aggregate({
      where: incomeWhere(tenantId, monthStart, end),
      _sum: { amount: true },
    }),
    prisma.plaidTransaction.aggregate({
      where: { tenantId, removed: false, account: { is: { tracked: true } } },
      _min: { date: true },
    }),
    prisma.recurringExpense.findMany({
      where: { tenantId, active: true, confirmed: true },
      select: { name: true, merchantPattern: true },
    }),
  ]);

  const isBill = billMatcher(bills);
  const firstDate = first._min.date ? toISODate(first._min.date) : null;

  return {
    month,
    previousMonth: firstDate && firstDate.slice(0, 7) < month ? shiftMonth(month, -1) : null,
    nextMonth: month < currentMonth ? shiftMonth(month, 1) : null,
    recap: buildRecap({
      month,
      today,
      firstDate,
      incomeThisMonth: Math.max(0, -Number(income._sum.amount ?? 0)),
      spending: transactions.map((t) => ({
        date: toISODate(t.date),
        amount: Number(t.amount),
        merchant: t.merchantName ?? t.name,
        category: formatCategoryName(t.categoryPrimary),
        isBill: isBill(t),
      })),
    }),
  };
}
