// When someone is paid. Every page that needs a payday works it out here: pay cycles,
// bills, the calendar and the forecast. No database, so the browser can use it too.

import {
  addUtcDays,
  type ISODate,
  lastDayOfMonth,
  startOfUtcDay,
  toISODate,
  utcDate,
} from "@/lib/calendar/dates";

export const PAY_FREQUENCIES = ["weekly", "biweekly", "semimonthly", "monthly"] as const;
export type PayFrequency = (typeof PAY_FREQUENCIES)[number];

/** What happens when a day of the month lands on a weekend. */
export const WEEKEND_RULES = ["before", "after", "none"] as const;
export type WeekendRule = (typeof WEEKEND_RULES)[number];

/** In `days`, this means the last day of the month, however long it is. */
export const LAST_DAY = 31;

export type PayRule =
  | { frequency: "weekly" | "biweekly"; anchor: Date }
  | { frequency: "semimonthly" | "monthly"; days: number[]; weekend: WeekendRule };

/** The part of UserSettings that says when payday is. */
export type PaySettings = {
  payFrequency: string;
  lastPaycheckDate: Date | null;
  payDays: number[];
  payWeekendRule: string;
};

export const PAY_FREQUENCY_WORDS: Record<PayFrequency, string> = {
  weekly: "every week",
  biweekly: "every two weeks",
  semimonthly: "twice a month",
  monthly: "every month",
};

/** Pay cycles in a month and a year, for splitting a bill between them. */
export const CYCLES_PER: Record<PayFrequency, { month: number; year: number }> = {
  weekly: { month: 4, year: 52 },
  biweekly: { month: 2, year: 26 },
  semimonthly: { month: 2, year: 24 },
  monthly: { month: 1, year: 12 },
};

/** Until someone says when they're paid, cycles start on alternate Fridays. */
const DEFAULT_ANCHOR = utcDate(2024, 0, 5);
const DEFAULT_DAYS = { semimonthly: [15, LAST_DAY], monthly: [LAST_DAY] };

const DAY_MS = 86_400_000;
/** Longer than any gap between two paydays, weekends included. */
const LONGEST_GAP_DAYS = 40;

export function toPayFrequency(value: string | null | undefined): PayFrequency {
  return PAY_FREQUENCIES.find((frequency) => frequency === value) ?? "biweekly";
}

export function isPaidByDate(frequency: PayFrequency): frequency is "semimonthly" | "monthly" {
  return frequency === "semimonthly" || frequency === "monthly";
}

/** Whether they've told us, rather than us assuming. */
export function hasPayday(settings: PaySettings | null | undefined): boolean {
  if (!settings) return false;
  return isPaidByDate(toPayFrequency(settings.payFrequency))
    ? settings.payDays.length > 0
    : settings.lastPaycheckDate !== null;
}

export function payRuleFrom(settings: PaySettings | null | undefined): PayRule {
  const frequency = toPayFrequency(settings?.payFrequency);
  if (!isPaidByDate(frequency)) {
    return { frequency, anchor: startOfUtcDay(settings?.lastPaycheckDate ?? DEFAULT_ANCHOR) };
  }
  const days = [...new Set(settings?.payDays ?? [])]
    .filter((day) => day >= 1 && day <= LAST_DAY)
    .sort((a, b) => a - b)
    .slice(0, frequency === "monthly" ? 1 : 2);
  return {
    frequency,
    days: days.length ? days : DEFAULT_DAYS[frequency],
    weekend: WEEKEND_RULES.find((rule) => rule === settings?.payWeekendRule) ?? "before",
  };
}

/** The same settings as a form holds them and the server takes them. */
export type Payday = {
  payFrequency: PayFrequency;
  lastPaycheckDate: ISODate | null;
  payDays: number[];
  payWeekendRule: WeekendRule;
};

/** Pass `known: false` for a rule nobody chose, so its made-up payday isn't shown as theirs. */
export function paydayOf(rule: PayRule, known: boolean): Payday {
  const byDate = "days" in rule;
  return {
    payFrequency: rule.frequency,
    lastPaycheckDate: !byDate && known ? toISODate(rule.anchor) : null,
    payDays: byDate ? rule.days : [],
    payWeekendRule: byDate ? rule.weekend : "before",
  };
}

/**
 * Two rules with the same key have the same paydays, always. So moving "last payday" on by
 * two weeks changes nothing.
 */
export function payRuleKey(rule: PayRule): string {
  if ("anchor" in rule) {
    const step = stepOf(rule.frequency);
    const day = Math.round(rule.anchor.getTime() / DAY_MS);
    return `${rule.frequency}:${((day % step) + step) % step}`;
  }
  return `${rule.frequency}:${rule.days.join(",")}:${rule.weekend}`;
}

function stepOf(frequency: "weekly" | "biweekly"): number {
  return frequency === "weekly" ? 7 : 14;
}

function moveOffWeekend(date: Date, rule: WeekendRule): Date {
  const weekday = date.getUTCDay();
  if (rule === "none" || (weekday !== 0 && weekday !== 6)) return date;
  if (rule === "before") return addUtcDays(date, weekday === 6 ? -1 : -2);
  return addUtcDays(date, weekday === 6 ? 2 : 1);
}

/** Every payday from `from` to `to`, both included, oldest first. */
export function paydaysBetween(rule: PayRule, from: Date, to: Date): Date[] {
  const start = startOfUtcDay(from);
  const end = startOfUtcDay(to);
  const out: Date[] = [];

  if ("anchor" in rule) {
    const step = stepOf(rule.frequency);
    const steps = Math.ceil((start.getTime() - rule.anchor.getTime()) / (step * DAY_MS));
    for (let day = addUtcDays(rule.anchor, steps * step); day <= end; day = addUtcDays(day, step)) {
      out.push(day);
    }
    return out;
  }

  // One month either side, because a weekend can push a payday into the next or last month.
  const months =
    (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + end.getUTCMonth() - start.getUTCMonth();
  for (let i = -1; i <= months + 1; i += 1) {
    const first = utcDate(start.getUTCFullYear(), start.getUTCMonth() + i, 1);
    const [year, month] = [first.getUTCFullYear(), first.getUTCMonth()];
    for (const day of rule.days) {
      const planned = utcDate(year, month, Math.min(day, lastDayOfMonth(year, month)));
      const payday = moveOffWeekend(planned, rule.weekend);
      if (payday >= start && payday <= end) out.push(payday);
    }
  }
  out.sort((a, b) => a.getTime() - b.getTime());
  return out.filter((day, i) => i === 0 || day.getTime() !== out[i - 1].getTime());
}

/** The pay cycle that `date` falls in: from a payday to the day before the next one. */
export function cycleContaining(rule: PayRule, date: Date): { startDate: Date; endDate: Date } {
  const day = startOfUtcDay(date);
  const before = paydaysBetween(rule, addUtcDays(day, -LONGEST_GAP_DAYS), day);
  const after = paydaysBetween(rule, addUtcDays(day, 1), addUtcDays(day, LONGEST_GAP_DAYS));
  return { startDate: before[before.length - 1], endDate: addUtcDays(after[0], -1) };
}

/** Every cycle that overlaps the time from `from` to `to`, oldest first. */
export function cyclesBetween(rule: PayRule, from: Date, to: Date) {
  const { startDate } = cycleContaining(rule, from);
  const starts = paydaysBetween(rule, startDate, addUtcDays(to, LONGEST_GAP_DAYS));
  return starts
    .slice(0, -1)
    .map((start, i) => ({ startDate: start, endDate: addUtcDays(starts[i + 1], -1) }))
    .filter((cycle) => cycle.startDate <= to);
}
