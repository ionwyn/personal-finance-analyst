import { format } from "date-fns";
import type { Prisma } from "@prisma/client";

import { formatUtcDay, startOfUtcMonth } from "@/lib/app-day";
import { addUtcMonths } from "@/lib/calendar/dates";

/**
 * What this month so far is compared with: last month up to the same day, or up to its
 * last day when it was shorter. All of last month would make every month look good at first.
 */
export function samePartOfLastMonth(today: Date) {
  const end = addUtcMonths(today, -1);
  const start = startOfUtcMonth(end);
  const first = formatUtcDay(start, { month: "short", day: "numeric" });
  const lastDay = end.getUTCDate();
  return { start, end, label: lastDay === 1 ? first : `${first}–${lastDay}` };
}

export function numberValue(value: Prisma.Decimal | number | null | undefined) {
  if (value == null) return 0;
  return typeof value === "number" ? value : value.toNumber();
}

export function monthLabel(key: string) {
  const [year, month] = key.split("-").map(Number);
  return format(new Date(year, month - 1, 1), "MMM");
}

export function delta(curr: number, prev: number) {
  if (!prev) return null;
  return ((curr - prev) / Math.abs(prev)) * 100;
}

export function isLiabilityType(type: string) {
  const lower = type.toLowerCase();
  return lower.includes("credit") || lower.includes("loan");
}
