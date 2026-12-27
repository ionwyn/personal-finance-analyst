import { addUtcDays, fromISODate, type ISODate, toISODate } from "@/lib/calendar/dates";
import { LAST_DAY, type PayRule, paydaysBetween, WEEKEND_RULES } from "@/lib/cycles/pay-rule";
import { normalizeMerchant } from "@/lib/cycles/utils";

export type Deposit = { date: ISODate; name: string; amount: number };
export type PaySchedule = {
  rule: PayRule;
  /** Who pays, as the statement has it. */
  name: string;
  lastDate: ISODate;
  amount: number;
  source: "settings" | "detected";
};

const DAY_MS = 86_400_000;
const daysBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / DAY_MS);

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Days of the month people are usually paid on. They win when several days fit equally well. */
const USUAL_DAYS = [LAST_DAY, 15, 1, 30, 16];
const DAYS = [...USUAL_DAYS, ...Array.from({ length: 31 }, (_, i) => i + 1)].filter(
  (day, i, all) => all.indexOf(day) === i
);

/** Every rule worth trying for deposits that are typically `gap` days apart, likeliest first. */
function possibleRules(gap: number, dates: Date[]): PayRule[] {
  const byDate = (frequency: "semimonthly" | "monthly", choices: number[][]): PayRule[] =>
    choices.flatMap((days) =>
      WEEKEND_RULES.map((weekend) => ({
        frequency,
        days: [...days].sort((a, b) => a - b),
        weekend,
      }))
    );
  const byWeek = (frequency: "weekly" | "biweekly"): PayRule[] =>
    [...dates].reverse().map((anchor) => ({ frequency, anchor }));

  if (gap >= 6 && gap <= 8) return byWeek("weekly");
  if (gap >= 13 && gap <= 17) {
    const pairs = DAYS.flatMap((a, i) =>
      DAYS.slice(i + 1)
        .filter((b) => Math.abs(a - b) >= 10 && Math.abs(a - b) <= 20)
        .map((b) => [a, b])
    );
    return [...byWeek("biweekly"), ...byDate("semimonthly", pairs)];
  }
  if (gap >= 27 && gap <= 33) {
    return byDate(
      "monthly",
      DAYS.map((day) => [day])
    );
  }
  return [];
}

/** 1 when every deposit came on a payday. A day or three out, say for a holiday, counts half. */
function fit(rule: PayRule, dates: Date[]): number {
  const paydays = paydaysBetween(
    rule,
    addUtcDays(dates[0], -4),
    addUtcDays(dates[dates.length - 1], 4)
  );
  const points = dates.map((date) => {
    const off = Math.min(...paydays.map((payday) => Math.abs(daysBetween(payday, date))));
    return off === 0 ? 1 : off <= 3 ? 0.5 : 0;
  });
  return points.reduce<number>((sum, point) => sum + point, 0) / dates.length;
}

/**
 * The biggest income source that arrives on a regular beat. Needs three deposits that keep
 * to it, so a one-off refund or e-transfer is never mistaken for pay.
 */
export function detectPaySchedule(deposits: Deposit[]): PaySchedule | null {
  const bySource = new Map<string, Deposit[]>();
  for (const deposit of deposits) {
    const key = normalizeMerchant(deposit.name);
    bySource.set(key, [...(bySource.get(key) ?? []), deposit]);
  }

  let best: { schedule: PaySchedule; total: number } | null = null;
  for (const group of bySource.values()) {
    if (group.length < 3) continue;
    const total = group.reduce((sum, d) => sum + d.amount, 0);
    if (best && total <= best.total) continue;

    const sorted = [...group].sort((a, b) => a.date.localeCompare(b.date));
    const dates = sorted.map((d) => fromISODate(d.date));
    const gaps = dates.slice(1).map((date, i) => daysBetween(dates[i], date));
    const typical = median(gaps);
    const steady = gaps.filter((gap) => Math.abs(gap - typical) <= 4).length / gaps.length;
    if (steady < 0.6) continue;

    let rule: PayRule | null = null;
    let bestFit = 0.6;
    for (const candidate of possibleRules(typical, dates)) {
      const score = fit(candidate, dates);
      if (score > bestFit) [rule, bestFit] = [candidate, score];
    }
    if (!rule) continue;

    best = {
      total,
      schedule: {
        rule,
        name: sorted[sorted.length - 1].name,
        lastDate: sorted[sorted.length - 1].date,
        // The last few, so a raise shows up quickly.
        amount: median(sorted.slice(-4).map((d) => d.amount)),
        source: "detected",
      },
    };
  }
  return best?.schedule ?? null;
}

/** Pay days after `today`, up to and including `end`. */
export function upcomingPaydays({ rule }: PaySchedule, today: ISODate, end: ISODate): ISODate[] {
  return paydaysBetween(rule, addUtcDays(fromISODate(today), 1), fromISODate(end)).map(toISODate);
}

/** The settings say when payday is; deposits say how much. Without a payday set, both do. */
export function payScheduleFrom(deposits: Deposit[], rule: PayRule | null): PaySchedule | null {
  const detected = detectPaySchedule(deposits);
  if (!rule) return detected;
  if (deposits.length === 0) return null;

  const dates = deposits.map((deposit) => fromISODate(deposit.date).getTime());
  const paydays = paydaysBetween(
    rule,
    addUtcDays(new Date(Math.min(...dates)), -3),
    addUtcDays(new Date(Math.max(...dates)), 3)
  );
  const nearPayday = deposits.filter((_, i) =>
    paydays.some((payday) => Math.abs(payday.getTime() - dates[i]) <= 2 * DAY_MS)
  );
  // Pay is the bulk of what lands near payday; small credits then are something else.
  const largest = Math.max(0, ...nearPayday.map((d) => d.amount));
  const paycheques = nearPayday
    .filter((d) => d.amount >= largest / 2)
    .sort((a, b) => a.date.localeCompare(b.date));
  const amount = detected?.amount ?? median(paycheques.slice(-4).map((d) => d.amount));
  if (!(amount > 0)) return null;

  const latest = paycheques[paycheques.length - 1];
  return {
    rule,
    name: latest?.name ?? detected?.name ?? "",
    lastDate: latest?.date ?? detected?.lastDate ?? deposits[0].date,
    amount,
    source: "settings",
  };
}
