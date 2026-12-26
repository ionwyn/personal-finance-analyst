import { DAY_MS, type Device } from "@contract/events";
import type { Alert, QueryResults } from "@contract/queries";

// ─── From rows to answers ───────────────────────────────────────────────────
// Pure, so it can be tested without a database. Days are "2026-12-25", in UTC.

const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10);
const timeOf = (day: string) => Date.parse(`${day}T00:00:00Z`);

/** Adds the days on which nothing happened, which a database leaves out. */
export function fillDays<T extends { day: string }>(
  rows: T[],
  { from, to }: { from: number; to: number },
  empty: Omit<T, "day">
): T[] {
  const byDay = new Map(rows.map((row) => [row.day, row]));
  const days: T[] = [];
  for (let time = timeOf(dayOf(from)); time < to; time += DAY_MS) {
    const day = dayOf(time);
    days.push(byDay.get(day) ?? ({ day, ...empty } as T));
  }
  return days;
}

/** Turns "how far each person got" into "how many got at least this far". */
export function reachedSteps(
  rows: { device: Device; reached: number; people: number }[],
  steps: number
): QueryResults["funnel"] {
  const atLeast = (list: typeof rows) =>
    Array.from({ length: steps }, (_, step) =>
      list.filter((row) => row.reached > step).reduce((sum, row) => sum + row.people, 0)
    );
  const devices = [...new Set(rows.map((row) => row.device))].map((device) => ({
    device,
    steps: atLeast(rows.filter((row) => row.device === device)),
  }));
  return {
    steps: atLeast(rows),
    devices: devices.sort((a, b) => b.steps[0] - a.steps[0] || a.device.localeCompare(b.device)),
  };
}

const mondayOf = (day: string) => {
  const time = timeOf(day);
  return dayOf(time - ((new Date(time).getUTCDay() + 6) % 7) * DAY_MS);
};

export function retentionTable(
  /** How many people were first seen on each day. */
  joined: { first: string; people: number }[],
  returned: { cohort: string; week: number; people: number }[],
  to: number
): QueryResults["retention"]["cohorts"] {
  const today = timeOf(dayOf(to));
  const cohorts = new Map<string, typeof joined>();
  for (const row of joined) {
    const week = mondayOf(row.first);
    cohorts.set(week, [...(cohorts.get(week) ?? []), row]);
  }
  return [...cohorts].map(([cohort, days]) => {
    const weeks = [];
    for (let week = 0; ; week += 1) {
      const eligible = days
        .filter((row) => timeOf(row.first) + 7 * (week + 1) * DAY_MS <= today)
        .reduce((sum, row) => sum + row.people, 0);
      if (eligible === 0) break;
      const found = returned.find((row) => row.cohort === cohort && row.week === week);
      weeks.push({ week, eligible, returned: found?.people ?? 0 });
    }
    return { week: cohort, people: days.reduce((sum, row) => sum + row.people, 0), weeks };
  });
}

const MINUTE_MS = 60_000;

/** Joins the minutes of one incident. A gap of a few minutes still counts as the same one. */
export function groupAlerts(minutes: (Omit<Alert, "from" | "to"> & { minute: number })[]): Alert[] {
  const open = new Map<string, Alert>();
  const alerts: Alert[] = [];
  for (const { minute, ...row } of [...minutes].sort((a, b) => a.minute - b.minute)) {
    const key = `${row.kind} ${row.path}`;
    const last = open.get(key);
    if (last && minute - last.to <= 5 * MINUTE_MS) {
      const worse = row.times > last.times;
      Object.assign(last, { to: minute, ...(worse ? row : {}) });
    } else {
      const alert = { ...row, from: minute, to: minute };
      open.set(key, alert);
      alerts.push(alert);
    }
  }
  return alerts.sort((a, b) => b.to - a.to || b.times - a.times);
}

/** The last hour, with the minutes in which nothing happened. */
export function fillMinutes(rows: { minute: number; events: number }[], to: number) {
  const byMinute = new Map(rows.map((row) => [row.minute, row.events]));
  const last = Math.floor(to / MINUTE_MS) * MINUTE_MS;
  return Array.from({ length: 60 }, (_, i) => {
    const minute = last - (59 - i) * MINUTE_MS;
    return { minute, events: byMinute.get(minute) ?? 0 };
  });
}
