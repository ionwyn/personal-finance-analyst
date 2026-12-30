import type { Prisma } from "@prisma/client";

import { appToday, startOfUtcMonth } from "@/lib/app-day";
import { addUtcDays } from "@/lib/calendar/dates";
import { getBillPayments } from "@/lib/cycles/paid-bills";
import { occurrencesInRange } from "@/lib/cycles/reservation";
import { prisma } from "@/lib/prisma";
import { formatCategoryName } from "@/lib/spending/category";
import { spendingWhere } from "@/lib/spending/classify";

import type { CalculationVariable } from "./types";

export type CalculatorData = {
  variables: CalculationVariable[];
  generatedAt: string;
};

function number(value: Prisma.Decimal | number | null | undefined): number {
  if (value == null) return 0;
  return typeof value === "number" ? value : Number(value.toString());
}

export function monthlyEquivalent(amount: number, frequency: string): number {
  switch (frequency) {
    case "weekly":
      return (amount * 52) / 12;
    case "biweekly":
      return (amount * 26) / 12;
    case "annual":
      return amount / 12;
    default:
      return amount;
  }
}

/**
 * A deliberately small set of explainable, tenant-scoped variable values.
 * Saved formulas reference these stable IDs; labels and balances may change
 * without changing the formula itself.
 */
export async function getCalculatorData(
  tenantId: string,
  now: Date = new Date()
): Promise<CalculatorData> {
  const today = appToday(now);
  const monthStart = startOfUtcMonth(today);
  const upcomingEnd = addUtcDays(today, 30);

  const [accounts, recurringExpenses, spending, paymentsFor] = await Promise.all([
    prisma.plaidAccount.findMany({
      where: { tenantId, tracked: true, type: "depository" },
      orderBy: { name: "asc" },
      select: { id: true, name: true, mask: true, currentBalance: true, availableBalance: true },
    }),
    prisma.recurringExpense.findMany({
      where: { tenantId, active: true, confirmed: true },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        amount: true,
        frequency: true,
        nextDueDate: true,
        merchantPattern: true,
      },
    }),
    prisma.plaidTransaction.groupBy({
      by: ["categoryPrimary"],
      where: spendingWhere(tenantId, monthStart, addUtcDays(today, 1)),
      _sum: { amount: true },
    }),
    getBillPayments(tenantId, today),
  ]);

  const cashBalance = accounts.reduce(
    (total, account) => total + number(account.currentBalance),
    0
  );
  const availableCash = accounts.reduce(
    (total, account) => total + number(account.availableBalance ?? account.currentBalance),
    0
  );
  const monthlyBills = recurringExpenses.reduce(
    (total, bill) => total + monthlyEquivalent(number(bill.amount), bill.frequency),
    0
  );
  // Count every occurrence: a weekly bill is due four or five times in 30 days,
  // and a stored due date that has passed still recurs. What's paid is left out once it's gone
  // from the balance, so "cash balance − bills due" doesn't take it off twice.
  const billsNext30 = recurringExpenses.reduce((total, bill) => {
    const { paymentFor } = paymentsFor(bill);
    const unpaid = occurrencesInRange(bill, today, upcomingEnd).filter(
      (due) => paymentFor(due)?.pending ?? true
    );
    return total + number(bill.amount) * unpaid.length;
  }, 0);

  const variables: CalculationVariable[] = [
    {
      id: "balance:all-current",
      label: "Cash balance",
      value: cashBalance,
      description: "Current balance across tracked chequing and savings accounts",
      group: "balances",
      source: "live",
    },
    {
      id: "balance:all-available",
      label: "Available cash",
      value: availableCash,
      description: "Available balance across tracked chequing and savings accounts",
      group: "balances",
      source: "live",
    },
    ...accounts.map<CalculationVariable>((account) => ({
      id: `account:${account.id}:current`,
      label: account.mask ? `${account.name} ··${account.mask}` : account.name,
      value: number(account.currentBalance),
      description: "Current balance from this tracked account",
      group: "balances",
      source: "live",
    })),
    {
      id: "bills:monthly",
      label: "Known monthly bills",
      value: monthlyBills,
      description: "Monthly equivalent of confirmed recurring expenses",
      group: "bills",
      source: "projected",
    },
    {
      id: "bills:next-30",
      label: "Bills due in 30 days",
      value: billsNext30,
      description: "Confirmed bills due in the next 30 days, without those already paid",
      group: "bills",
      source: "projected",
    },
  ];

  let monthSpending = 0;
  for (const row of spending) {
    const value = number(row._sum.amount);
    monthSpending += value;
    if (!row.categoryPrimary) continue;
    variables.push({
      id: `spending:month:${row.categoryPrimary}`,
      label: `${formatCategoryName(row.categoryPrimary)} this month`,
      value,
      description: "Posted expense spending since the start of this month",
      group: "spending",
      source: "live",
    });
  }
  variables.push({
    id: "spending:month-total",
    label: "All spending this month",
    value: monthSpending,
    description: "Posted expense spending since the start of this month",
    group: "spending",
    source: "live",
  });

  return { variables, generatedAt: now.toISOString() };
}
