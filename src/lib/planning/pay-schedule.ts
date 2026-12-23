import { cadenceOccurrences } from "@/lib/calendar/sources/projections";
import {
  addUtcDays,
  addUtcMonths,
  fromISODate,
  type ISODate,
  toISODate,
} from "@/lib/calendar/dates";
import { normalizeMerchant } from "@/lib/cycles/utils";

export type Deposit = { date: ISODate; name: string; amount: number };
export type PayCadence = "weekly" | "biweekly" | "monthly";
export type PaySchedule = {
  cadence: PayCadence;
  lastDate: ISODate;
  amount: number;
  source: "settings" | "detected";
};

const DAY_MS = 86_400_000;
const daysBetween = (a: ISODate, b: ISODate) =>
  Math.round((fromISODate(b).getTime() - fromISODate(a).getTime()) / DAY_MS);

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function cadenceFor(gap: number): PayCadence | null {
  if (gap >= 6 && gap <= 8) return "weekly";
  if (gap >= 13 && gap <= 16) return "biweekly";
  if (gap >= 27 && gap <= 32) return "monthly";
  return null;
}

/**
 * The biggest income source that arrives on a regular beat. Needs three deposits
 * and a steady gap, so a one-off refund or e-transfer is never mistaken for pay.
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
    const sorted = [...group].sort((a, b) => a.date.localeCompare(b.date));
    const gaps = sorted.slice(1).map((d, i) => daysBetween(sorted[i].date, d.date));
    const typical = median(gaps);
    const cadence = cadenceFor(typical);
    const steady = gaps.filter((gap) => Math.abs(gap - typical) <= 3).length / gaps.length;
    if (!cadence || steady < 0.6) continue;

    const total = sorted.reduce((sum, d) => sum + d.amount, 0);
    if (best && total <= best.total) continue;
    best = {
      total,
      schedule: {
        cadence,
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
export function upcomingPaydays(schedule: PaySchedule, today: ISODate, end: ISODate): ISODate[] {
  const start = toISODate(addUtcDays(fromISODate(today), 1));
  if (schedule.cadence !== "monthly") {
    const step = schedule.cadence === "weekly" ? 7 : 14;
    return cadenceOccurrences({ start, end }, schedule.lastDate, step);
  }
  const out: ISODate[] = [];
  const anchor = fromISODate(schedule.lastDate);
  for (let i = 1; i <= 60; i += 1) {
    const date = toISODate(addUtcMonths(anchor, i));
    if (date > end) break;
    if (date >= start) out.push(date);
  }
  return out;
}

export function paydaysPerYear(cadence: PayCadence): number {
  return cadence === "weekly" ? 52 : cadence === "biweekly" ? 26 : 12;
}
