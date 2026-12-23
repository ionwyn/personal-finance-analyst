import type { Prisma } from "@prisma/client";

import { appToday, startOfUtcMonth, trailingMonthKeys, utcMonthKey } from "@/lib/app-day";
import {
  addUtcDays,
  addUtcMonths,
  fromISODate,
  type ISODate,
  lastDayOfMonth,
  toISODate,
  utcDate,
} from "@/lib/calendar/dates";
import { occurrencesInRange } from "@/lib/cycles/reservation";
import { getPortfolioHoldingsData } from "@/lib/investments/analytics";
import { billMatcher } from "@/lib/planning/bills";
import {
  type EverydaySpending,
  forecastCash,
  type ForecastEvent,
  measureEverydaySpending,
} from "@/lib/planning/forecast";
import { checkFinancialHealth, type HealthReport } from "@/lib/planning/health";
import {
  type Deposit,
  detectPaySchedule,
  median,
  type PaySchedule,
  upcomingPaydays,
} from "@/lib/planning/pay-schedule";
import { prisma } from "@/lib/prisma";
import { bucketWhere } from "@/lib/spending/classify";

export const FORECAST_DAYS = 90;
const HISTORY_MONTHS = 6;
const EVERYDAY_WEEKS = 13;
/** Used only when no card payment day is set: the usual grace period. */
const ASSUMED_CARD_GRACE_DAYS = 21;

export type PlanDebt = {
  /** Null for a linked account whose terms haven't been entered yet. */
  id: string | null;
  accountId: string | null;
  name: string;
  balance: number;
  aprPct: number | null;
  minPayment: number | null;
};

export type PlanSettings = {
  lowBalanceAlert: number;
  extraDebtPayment: number;
  currentAge: number | null;
  /** Null means "use what was measured". */
  monthlyContribution: number | null;
  annualSpending: number | null;
  annualReturnPct: number;
  inflationPct: number;
  withdrawalRatePct: number;
};

export const DEFAULT_PLAN_SETTINGS: PlanSettings = {
  lowBalanceAlert: 500,
  extraDebtPayment: 0,
  currentAge: null,
  monthlyContribution: null,
  annualSpending: null,
  annualReturnPct: 6,
  inflationPct: 2.1,
  withdrawalRatePct: 4,
};

export type PlanData = {
  today: ISODate;
  forecast: {
    startBalance: number;
    accountNames: string[];
    savingsBalance: number;
    events: ForecastEvent[];
    everyday: EverydaySpending & { weeksMeasured: number };
    pay: PaySchedule | null;
    /** Bills spotted but not confirmed, so not in the forecast. */
    unconfirmedBills: number;
    /** Confirmed bills with no due date, which can't be placed on a day. */
    undatedBills: string[];
    cardDateAssumed: boolean;
  };
  debts: PlanDebt[];
  longTerm: { investments: number; measuredContribution: number; measuredAnnualSpending: number };
  monthly: { income: number; spending: number; monthsMeasured: number };
  health: HealthReport;
  settings: PlanSettings;
};

const num = (value: Prisma.Decimal | number | null | undefined) =>
  value == null ? 0 : Number(value);

/** The next time `dayOfMonth` comes around after `today`. */
export function nextDayOfMonth(today: Date, dayOfMonth: number): Date {
  const inMonth = (month: Date) => {
    const year = month.getUTCFullYear();
    const index = month.getUTCMonth();
    return utcDate(year, index, Math.min(dayOfMonth, lastDayOfMonth(year, index)));
  };
  const thisMonth = inMonth(today);
  return thisMonth > today ? thisMonth : inMonth(addUtcMonths(startOfUtcMonth(today), 1));
}

/**
 * Average income and spending over whole months. The current month is partial and
 * the first month on record usually is too, so neither is used.
 */
export function monthlyAverages(
  rows: { month: string; amount: number; bucket: "income" | "spending" }[],
  today: Date
) {
  const complete = trailingMonthKeys(today, HISTORY_MONTHS + 1).slice(0, -1);
  const firstMonth = rows.reduce((min, r) => (r.month < min ? r.month : min), "9999-99");
  let months = complete.filter((key) => key > firstMonth);
  if (months.length === 0) months = complete.filter((key) => key === firstMonth);

  const total = (bucket: "income" | "spending") =>
    rows
      .filter((r) => r.bucket === bucket && months.includes(r.month))
      .reduce((sum, r) => sum + r.amount, 0);
  const divisor = Math.max(1, months.length);
  return {
    income: total("income") / divisor,
    spending: Math.max(0, total("spending")) / divisor,
    monthsMeasured: months.length,
  };
}

export async function getPlanData(tenantId: string, now: Date = new Date()): Promise<PlanData> {
  const today = appToday(now);
  const todayIso = toISODate(today);
  const horizon = addUtcDays(today, FORECAST_DAYS);
  const historyStart = addUtcMonths(startOfUtcMonth(today), -HISTORY_MONTHS);
  const historyWhere = { tenantId, date: { gte: historyStart, lt: addUtcDays(today, 1) } };
  const txSelect = { date: true, amount: true, name: true, merchantName: true } as const;

  const [accounts, userSettings, plan, debtRows, recurring, spendingTx, incomeTx, portfolio] =
    await Promise.all([
      prisma.plaidAccount.findMany({
        where: { tenantId, tracked: true },
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          type: true,
          subtype: true,
          currentBalance: true,
          availableBalance: true,
          limit: true,
        },
      }),
      prisma.userSettings.findUnique({ where: { tenantId } }),
      prisma.financialPlan.findUnique({ where: { tenantId } }),
      prisma.debt.findMany({ where: { tenantId }, orderBy: { createdAt: "asc" } }),
      prisma.recurringExpense.findMany({
        where: { tenantId, active: true, dismissedAt: null },
        select: {
          name: true,
          amount: true,
          frequency: true,
          nextDueDate: true,
          merchantPattern: true,
          confirmed: true,
        },
      }),
      prisma.plaidTransaction.findMany({
        where: { ...historyWhere, ...bucketWhere("spending") },
        select: txSelect,
      }),
      prisma.plaidTransaction.findMany({
        where: { ...historyWhere, ...bucketWhere("income") },
        select: txSelect,
      }),
      getPortfolioHoldingsData(tenantId),
    ]);

  // ─── Balances ───
  const deposits = accounts.filter((a) => a.type === "depository");
  const isSavings = (a: (typeof deposits)[number]) => a.subtype === "savings";
  const chequing = deposits.some((a) => !isSavings(a))
    ? deposits.filter((a) => !isSavings(a))
    : deposits;
  const savings = deposits.filter((a) => !chequing.includes(a));
  const sum = (rows: typeof deposits) =>
    rows.reduce((total, a) => total + num(a.currentBalance ?? a.availableBalance), 0);
  const cards = accounts.filter((a) => a.type === "credit");
  // Some banks report money owed as negative; either way it is owed.
  const cardOwed = cards.reduce((total, a) => total + Math.abs(num(a.currentBalance)), 0);

  // ─── Paycheques ───
  const incomeDeposits: Deposit[] = incomeTx.map((t) => ({
    date: toISODate(t.date),
    name: t.merchantName ?? t.name,
    amount: Math.abs(num(t.amount)),
  }));
  const pay = resolvePaySchedule(incomeDeposits, userSettings);

  // ─── Events ───
  const confirmed = recurring.filter((r) => r.confirmed);
  const events: ForecastEvent[] = [];
  if (pay) {
    for (const date of upcomingPaydays(pay, todayIso, toISODate(horizon))) {
      events.push({ date, label: "Paycheque", amount: pay.amount, kind: "income" });
      const planned = num(userSettings?.defaultFixedSavings);
      if (planned > 0) {
        events.push({ date, label: "Planned savings", amount: -planned, kind: "savings" });
      }
    }
  }
  for (const bill of confirmed) {
    for (const date of occurrencesInRange(bill, addUtcDays(today, 1), horizon)) {
      events.push({
        date: toISODate(date),
        label: bill.name,
        amount: -num(bill.amount),
        kind: "bill",
      });
    }
  }
  const cardDay = userSettings?.ccPaymentDayOfMonth ?? null;
  if (cardOwed > 0) {
    const due = cardDay
      ? nextDayOfMonth(today, cardDay)
      : addUtcDays(today, ASSUMED_CARD_GRACE_DAYS);
    events.push({
      date: toISODate(due),
      label: "Card balance",
      amount: -cardOwed,
      kind: "card",
    });
  }
  events.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);

  // ─── Everyday spending, without the bills already listed above ───
  const isBill = billMatcher(confirmed);
  const dailyTotals = new Map<ISODate, number>();
  for (const t of spendingTx) {
    if (isBill(t)) continue;
    const day = toISODate(t.date);
    dailyTotals.set(day, (dailyTotals.get(day) ?? 0) + num(t.amount));
  }
  const everyday = measureEverydaySpending(dailyTotals, todayIso, EVERYDAY_WEEKS);

  // ─── Averages, debts, health ───
  const monthly = monthlyAverages(
    [
      ...spendingTx.map((t) => ({
        month: utcMonthKey(t.date),
        amount: num(t.amount),
        bucket: "spending" as const,
      })),
      ...incomeTx.map((t) => ({
        month: utcMonthKey(t.date),
        amount: -num(t.amount),
        bucket: "income" as const,
      })),
    ],
    today
  );

  const settings = readPlanSettings(plan);
  const startBalance = sum(chequing);
  const lowestSoon = deposits.length
    ? forecastCash({
        today: todayIso,
        days: 60,
        startBalance,
        events,
        everyday,
        lowBalanceAlert: settings.lowBalanceAlert,
      }).lowest.balance
    : null;

  return {
    today: todayIso,
    forecast: {
      startBalance,
      accountNames: chequing.map((a) => a.name),
      savingsBalance: sum(savings),
      events,
      everyday,
      pay,
      unconfirmedBills: recurring.length - confirmed.length,
      undatedBills: confirmed.filter((r) => !r.nextDueDate).map((r) => r.name),
      cardDateAssumed: cardOwed > 0 && !cardDay,
    },
    debts: listDebts(accounts, debtRows),
    longTerm: {
      investments: portfolio.summary.portfolioCAD,
      measuredContribution: Math.max(0, Math.round(monthly.income - monthly.spending)),
      measuredAnnualSpending: Math.round(monthly.spending * 12),
    },
    monthly,
    health: checkFinancialHealth({
      cash: sum(deposits),
      monthlySpending: monthly.spending,
      monthlyIncome: monthly.income,
      cardOwed,
      cardLimit: cards.reduce((total, a) => total + num(a.limit), 0),
      lowestForecast: lowestSoon,
      lowBalanceAlert: settings.lowBalanceAlert,
    }),
    settings,
  };
}

/**
 * The pay-cycle settings say when payday is; deposits say how much. Without
 * settings, both come from the deposits.
 */
function resolvePaySchedule(
  deposits: Deposit[],
  settings: { lastPaycheckDate: Date | null; payFrequencyDays: number } | null
): PaySchedule | null {
  const detected = detectPaySchedule(deposits);
  if (!settings?.lastPaycheckDate) return detected;

  const anchor = settings.lastPaycheckDate;
  const step = settings.payFrequencyDays;
  const nearPayday = deposits.filter((deposit) => {
    const days = Math.round((fromISODate(deposit.date).getTime() - anchor.getTime()) / 86_400_000);
    const offset = ((days % step) + step) % step;
    return Math.min(offset, step - offset) <= 2;
  });
  // Pay is the bulk of what lands near payday; small credits then are something else.
  const largest = Math.max(0, ...nearPayday.map((d) => d.amount));
  const paycheques = nearPayday
    .filter((d) => d.amount >= largest / 2)
    .sort((a, b) => a.date.localeCompare(b.date));
  const amount = detected?.amount ?? median(paycheques.slice(-4).map((d) => d.amount));
  if (!(amount > 0)) return null;

  return {
    cadence: step === 7 ? "weekly" : "biweekly",
    lastDate: toISODate(anchor),
    amount,
    source: "settings",
  };
}

function listDebts(
  accounts: { id: string; name: string; type: string; currentBalance: Prisma.Decimal | null }[],
  rows: {
    id: string;
    accountId: string | null;
    name: string;
    balance: Prisma.Decimal | null;
    aprPct: Prisma.Decimal;
    minPayment: Prisma.Decimal;
  }[]
): PlanDebt[] {
  const byAccount = new Map(rows.flatMap((r) => (r.accountId ? [[r.accountId, r] as const] : [])));
  const linked = accounts
    .filter((a) => a.type === "credit" || a.type === "loan")
    .map((a) => {
      const terms = byAccount.get(a.id);
      return {
        id: terms?.id ?? null,
        accountId: a.id,
        name: a.name,
        balance: Math.abs(num(a.currentBalance)),
        aprPct: terms ? num(terms.aprPct) : null,
        minPayment: terms ? num(terms.minPayment) : null,
      };
    });
  const manual = rows
    .filter((r) => !r.accountId)
    .map((r) => ({
      id: r.id,
      accountId: null,
      name: r.name,
      balance: num(r.balance),
      aprPct: num(r.aprPct),
      minPayment: num(r.minPayment),
    }));
  return [...linked, ...manual];
}

export function readPlanSettings(
  plan: Prisma.FinancialPlanGetPayload<object> | null
): PlanSettings {
  if (!plan) return DEFAULT_PLAN_SETTINGS;
  return {
    lowBalanceAlert: num(plan.lowBalanceAlert),
    extraDebtPayment: num(plan.extraDebtPayment),
    currentAge: plan.currentAge,
    monthlyContribution: plan.monthlyContribution === null ? null : num(plan.monthlyContribution),
    annualSpending: plan.annualSpending === null ? null : num(plan.annualSpending),
    annualReturnPct: num(plan.annualReturnPct),
    inflationPct: num(plan.inflationPct),
    withdrawalRatePct: num(plan.withdrawalRatePct),
  };
}
