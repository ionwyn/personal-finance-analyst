import { appToday } from "@/lib/app-day";
import { addUtcDays, addUtcMonths, type ISODate, toISODate } from "@/lib/calendar/dates";
import { getCurrentCycleData } from "@/lib/cycles/getCurrentCycle";
import {
  hasPayday,
  type Payday,
  type PayFrequency,
  paydayOf,
  payRuleFrom,
} from "@/lib/cycles/pay-rule";
import { getRecurringCandidates } from "@/lib/cycles/recurring-candidates";
import { type DiscoveryCandidate, normalizeMerchant } from "@/lib/cycles/utils";
import { detectPaySchedule } from "@/lib/planning/pay-schedule";
import { prisma } from "@/lib/prisma";
import { nextStep, setupProgress, type SetupProgress } from "@/lib/setup/steps";
import { categorizeForSpending } from "@/lib/spending/classify";

export type FoundPay = {
  /** Who pays: the words every one of these deposits has on the statement. */
  name: string;
  amount: number;
  frequency: PayFrequency;
  /** False when the bank calls it something else, so it needs an income source to count. */
  countsAsIncome: boolean;
};

export type Setup = {
  today: ISODate;
  done: SetupProgress;
  /** What they chose, or else what their deposits suggest. */
  payday: Payday;
  found: FoundPay | null;
  /** Linked, but the bank hasn't sent any transactions yet. */
  arriving: boolean;
  candidates: DiscoveryCandidate[];
  billCount: number;
  buffer: number;
  hasCard: boolean;
  cardDay: number | null;
  /** The reward: only worked out once every step is done. */
  result: { safeToSave: number; shortBy: number; nextPayday: ISODate } | null;
};

/** Whether the guide is still showing. Anything else that asks for attention waits for it. */
export async function isSettingUp(tenantId: string): Promise<boolean> {
  const settings = await prisma.userSettings.findUnique({
    where: { tenantId },
    select: { setupFinishedAt: true },
  });
  return !settings?.setupFinishedAt;
}

/** Everything the setup guide needs, or null once it's finished or closed. */
export async function getSetup(tenantId: string): Promise<Setup | null> {
  const settings = await prisma.userSettings.findUnique({ where: { tenantId } });
  if (settings?.setupFinishedAt) return null;

  const [accounts, billCount, transactionCount] = await Promise.all([
    prisma.plaidAccount.findMany({
      where: { tenantId, tracked: true },
      select: { type: true },
    }),
    prisma.recurringExpense.count({ where: { tenantId, confirmed: true, active: true } }),
    prisma.plaidTransaction.count({ where: { tenantId, removed: false } }),
  ]);
  const paydaySet = hasPayday(settings);
  const done = setupProgress({
    hasBank: accounts.some((account) => account.type === "depository"),
    hasPayday: paydaySet,
    marked: settings?.setupStepsDone ?? [],
  });
  const next = nextStep(done);

  const [pay, candidates, cycle] = await Promise.all([
    done.payday ? null : findPay(tenantId),
    done.bank && !done.bills ? getRecurringCandidates(tenantId) : [],
    next === null ? getCurrentCycleData(tenantId) : null,
  ]);

  return {
    today: toISODate(appToday()),
    done,
    payday: pay ? paydayOf(pay.rule, true) : paydayOf(payRuleFrom(settings), paydaySet),
    found: pay?.found ?? null,
    arriving: done.bank && transactionCount === 0,
    candidates,
    billCount,
    buffer: Number(settings?.sweepBuffer ?? 100),
    hasCard: accounts.some((account) => account.type === "credit"),
    cardDay: settings?.ccPaymentDayOfMonth ?? null,
    result: cycle && {
      safeToSave: Number(cycle.safeToSweep.amount),
      shortBy: Math.max(0, -Number(cycle.safeToSweep.rawAmount)),
      nextPayday: toISODate(addUtcDays(cycle.cycle.endDate, 1)),
    },
  };
}

/** Regular money that isn't pay, however large. */
const NOT_PAY = new Set([
  "TRANSFER_IN_ACCOUNT_TRANSFER",
  "TRANSFER_IN_SAVINGS",
  "TRANSFER_IN_INVESTMENT_AND_RETIREMENT_FUNDS",
  "TRANSFER_IN_CASH_ADVANCES_AND_LOANS",
  "INCOME_INTEREST_EARNED",
  "INCOME_DIVIDENDS",
  "INCOME_TAX_REFUND",
]);

/**
 * The most likely pay among six months of deposits. Banks often file pay under transfers,
 * so this looks at every deposit and not only at what already counts as income.
 */
async function findPay(tenantId: string) {
  const rows = await prisma.plaidTransaction.findMany({
    where: {
      tenantId,
      removed: false,
      supersededById: null,
      pending: false,
      amount: { lt: 0 },
      date: { gte: addUtcMonths(appToday(), -6) },
      account: { is: { type: "depository", tracked: true } },
    },
  });
  const deposits = rows
    .filter((row) => {
      const bucket = categorizeForSpending(row);
      return (
        (bucket === "income" || bucket === "transfer" || bucket === "spending") &&
        !NOT_PAY.has(row.categoryDetailed ?? "")
      );
    })
    .map((row) => ({
      date: toISODate(row.date),
      name: row.merchantName || row.name,
      amount: Math.abs(Number(row.amount)),
      countsAsIncome: categorizeForSpending(row) === "income",
    }));

  const schedule = detectPaySchedule(deposits);
  if (!schedule) return null;
  const words = normalizeMerchant(schedule.name);
  const same = deposits.filter((deposit) => normalizeMerchant(deposit.name) === words);
  const found: FoundPay = {
    name: same.every((d) => d.name.toUpperCase().includes(words)) ? words : schedule.name,
    amount: schedule.amount,
    frequency: schedule.rule.frequency,
    countsAsIncome: same.every((deposit) => deposit.countsAsIncome),
  };
  return { rule: schedule.rule, found };
}
