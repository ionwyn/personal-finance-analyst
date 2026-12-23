// ─── The app's calendar day ─────────────────────────────────────────────────
// Bank transactions carry a *date*, not a moment: Plaid's "2026-12-01" is stored
// as 2026-12-01T00:00:00Z. Comparing those against local-time month boundaries
// (date-fns `startOfMonth`) shifts them by the UTC offset, so west of Greenwich
// everything dated the 1st — rent, payday — lands in the previous month.
//
// The fix is to do all calendar math on UTC days, and to translate "now" into
// the user's calendar day exactly once, here.

import { addUtcDays, addUtcMonths, toISODate, utcDate } from "@/lib/calendar/dates";

export function isTimeZone(value: string | null | undefined): value is string {
  if (!value) return false;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

let visitorZone: () => string | undefined = () => undefined;

/** Filled in by visitor-zone.ts. This file also runs in the browser, which can't load that one. */
export function setVisitorZoneSource(source: () => string | undefined) {
  visitorZone = source;
}

/**
 * The timezone that decides when a day starts: the visitor's own while answering
 * their request (see visitor-zone.ts). Work nobody is waiting on, such as a scheduled
 * sync, uses `APP_TIMEZONE`, and then the machine's timezone.
 */
export function appTimeZone(): string | undefined {
  const configured = process.env.APP_TIMEZONE?.trim();
  // A typo in the env var should not take every page down.
  return visitorZone() ?? (isTimeZone(configured) ? configured : undefined);
}

/** YYYY-MM-DD of an instant, as seen on the user's calendar. */
export function isoDayInAppZone(instant: Date, timeZone = appTimeZone()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** The user's current calendar day as a UTC-midnight Date, comparable to Plaid dates. */
export function appToday(now: Date = new Date(), timeZone = appTimeZone()): Date {
  return new Date(`${isoDayInAppZone(now, timeZone)}T00:00:00.000Z`);
}

/**
 * The same day for code that does its math in server-local time (date-fns).
 * Noon keeps the calendar date stable across daylight-saving changes.
 */
export function appTodayLocal(now: Date = new Date(), timeZone = appTimeZone()): Date {
  const day = appToday(now, timeZone);
  return new Date(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 12);
}

export function startOfUtcMonth(day: Date): Date {
  return utcDate(day.getUTCFullYear(), day.getUTCMonth(), 1);
}

export function startOfUtcYear(day: Date): Date {
  return utcDate(day.getUTCFullYear(), 0, 1);
}

/** Exclusive upper bound that includes all of `day`. */
export function endExclusive(day: Date): Date {
  return addUtcDays(day, 1);
}

/** "2026-12" for a UTC calendar day. */
export function utcMonthKey(day: Date): string {
  return toISODate(day).slice(0, 7);
}

/** The last `count` month keys, oldest first, ending with the month of `day`. */
export function trailingMonthKeys(day: Date, count: number): string[] {
  const first = startOfUtcMonth(day);
  return Array.from({ length: count }, (_, i) => utcMonthKey(addUtcMonths(first, i - count + 1)));
}

export function daysInUtcMonth(day: Date): number {
  return utcDate(day.getUTCFullYear(), day.getUTCMonth() + 1, 0).getUTCDate();
}

/** Format a UTC calendar day without re-interpreting it in local time. */
export function formatUtcDay(day: Date, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(day);
}
