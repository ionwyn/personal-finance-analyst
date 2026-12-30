// ─── Hand-maintained agency schedules (config) ──────────────────────────────
// FOMC, Bank of Canada, and Statistics Canada do not expose a free release-
// calendar API, so their forward dates are encoded here. This is the rule-rot
// surface the design calls out: every block carries `confirmedThrough` (shown
// in the UI) and an `asOf` note. Re-verify against the official calendars each
// year and extend the base date lists. Keep all such dates in THIS file only.
//
//   FOMC:    https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm
//   BoC:     https://www.bankofcanada.ca/press/upcoming-events/
//   StatCan: https://www150.statcan.gc.ca/n1/dai-quo/cal1-eng.htm

import {
  addUtcDays,
  addUtcMonths,
  fromISODate,
  lastDayOfMonth,
  nthWeekdayOfMonth,
  toISODate,
  utcDate,
} from "@/lib/calendar/dates";
import type { CalendarCategory, CalendarConfidence } from "@/lib/calendar/types";

export type ScheduleEvent = {
  date: string; // YYYY-MM-DD
  /** Hide-key prefix; the event id becomes `${itemKey}:${date}`. */
  itemKey: string;
  type: string;
  title: string;
  confidence: CalendarConfidence;
};

export type FixedSchedule = {
  id: string;
  category: CalendarCategory;
  label: string;
  attribution: string;
  /** Last date this schedule is known-good through. */
  confirmedThrough: string;
  asOf: string;
  events: ScheduleEvent[];
  items: { key: string; label: string }[];
};

const plus = (iso: string, days: number) => toISODate(addUtcDays(fromISODate(iso), days));

// ── US Federal Reserve / FOMC ───────────────────────────────────────────────
// Decision day = second meeting day. Minutes land three weeks after each meeting.
// The meeting of October 2027 is about strategy only and decides nothing, so it isn't here.
const FOMC_MEETINGS: { date: string; sep: boolean }[] = [
  { date: "2026-01-28", sep: false },
  { date: "2026-03-18", sep: true },
  { date: "2026-04-29", sep: false },
  { date: "2026-06-17", sep: true },
  { date: "2026-07-29", sep: false },
  { date: "2026-09-16", sep: true },
  { date: "2026-10-28", sep: false },
  { date: "2026-12-09", sep: true },
  { date: "2027-01-27", sep: false },
  { date: "2027-03-17", sep: true },
  { date: "2027-04-28", sep: false },
  { date: "2027-06-09", sep: true },
  { date: "2027-07-28", sep: false },
  { date: "2027-09-15", sep: true },
  { date: "2027-11-17", sep: true },
];

export const FOMC_SCHEDULE: FixedSchedule = {
  id: "fomc",
  category: "macro-us",
  label: "Federal Reserve",
  attribution: "Federal Reserve (FOMC)",
  confirmedThrough: "2027-12-31",
  asOf: "2026-12-30",
  events: FOMC_MEETINGS.flatMap((m) => {
    const events: ScheduleEvent[] = [
      {
        date: m.date,
        itemKey: "fomc-meeting",
        type: "fomc-meeting",
        title: "FOMC rate decision",
        confidence: "scheduled",
      },
      {
        date: plus(m.date, 21),
        itemKey: "fomc-minutes",
        type: "fomc-minutes",
        title: "FOMC minutes",
        confidence: "estimated",
      },
    ];
    if (m.sep) {
      events.push({
        date: m.date,
        itemKey: "fomc-sep",
        type: "fomc-sep",
        title: "Fed economic projections (SEP)",
        confidence: "scheduled",
      });
    }
    return events;
  }),
  items: [
    { key: "fomc-meeting", label: "FOMC rate decisions" },
    { key: "fomc-minutes", label: "FOMC minutes" },
    { key: "fomc-sep", label: "Fed economic projections" },
  ],
};

// ── Bank of Canada ──────────────────────────────────────────────────────────
// Fixed announcement dates. MPR at Jan/Apr/Jul/Oct. Summary of Deliberations two weeks
// after each decision.
const BOC_DECISIONS: { date: string; mpr: boolean }[] = [
  { date: "2026-01-28", mpr: true },
  { date: "2026-03-18", mpr: false },
  { date: "2026-04-29", mpr: true },
  { date: "2026-06-10", mpr: false },
  { date: "2026-07-15", mpr: true },
  { date: "2026-09-02", mpr: false },
  { date: "2026-10-28", mpr: true },
  { date: "2026-12-09", mpr: false },
  { date: "2027-01-27", mpr: true },
  { date: "2027-03-03", mpr: false },
  { date: "2027-04-28", mpr: true },
  { date: "2027-06-02", mpr: false },
  { date: "2027-07-21", mpr: true },
  { date: "2027-09-08", mpr: false },
  { date: "2027-10-27", mpr: true },
  { date: "2027-12-08", mpr: false },
];

export const BOC_SCHEDULE: FixedSchedule = {
  id: "boc",
  category: "macro-ca",
  label: "Bank of Canada",
  attribution: "Bank of Canada",
  confirmedThrough: "2027-12-31",
  asOf: "2026-12-30",
  events: BOC_DECISIONS.flatMap((m) => {
    const events: ScheduleEvent[] = [
      {
        date: m.date,
        itemKey: "boc-decision",
        type: "boc-decision",
        title: "BoC rate decision",
        confidence: "scheduled",
      },
      {
        date: plus(m.date, 14),
        itemKey: "boc-deliberations",
        type: "boc-deliberations",
        title: "BoC Summary of Deliberations",
        confidence: "estimated",
      },
    ];
    if (m.mpr) {
      events.push({
        date: m.date,
        itemKey: "boc-mpr",
        type: "boc-mpr",
        title: "Monetary Policy Report",
        confidence: "scheduled",
      });
    }
    return events;
  }),
  items: [
    { key: "boc-decision", label: "BoC rate decisions" },
    { key: "boc-mpr", label: "Monetary Policy Report" },
    { key: "boc-deliberations", label: "Summary of Deliberations" },
  ],
};

// ── Statistics Canada ───────────────────────────────────────────────────────
// Dates it has announced. GDP is the monthly one, by industry. Later months follow the usual
// pattern (jobs on the first Friday that isn't the 1st to 3rd, prices on the third Monday, GDP
// on the last weekday) and are marked as estimated.
const STATCAN_RELEASES: { month: string; lfs: number; cpi: number; gdp: string }[] = [
  { month: "2026-01", lfs: 9, cpi: 19, gdp: "2026-01-30" },
  { month: "2026-02", lfs: 6, cpi: 17, gdp: "2026-02-27" },
  { month: "2026-03", lfs: 13, cpi: 16, gdp: "2026-03-31" },
  { month: "2026-04", lfs: 10, cpi: 20, gdp: "2026-04-30" },
  { month: "2026-05", lfs: 8, cpi: 19, gdp: "2026-05-29" },
  { month: "2026-06", lfs: 5, cpi: 22, gdp: "2026-06-30" },
  { month: "2026-07", lfs: 10, cpi: 20, gdp: "2026-07-31" },
  { month: "2026-08", lfs: 7, cpi: 17, gdp: "2026-08-28" },
  { month: "2026-09", lfs: 4, cpi: 14, gdp: "2026-09-29" },
  { month: "2026-10", lfs: 9, cpi: 19, gdp: "2026-10-30" },
  { month: "2026-11", lfs: 6, cpi: 16, gdp: "2026-11-30" },
  { month: "2026-12", lfs: 4, cpi: 14, gdp: "2026-12-23" },
  { month: "2027-01", lfs: 8, cpi: 18, gdp: "2027-01-29" },
  { month: "2027-02", lfs: 5, cpi: 16, gdp: "2027-03-01" },
  { month: "2027-03", lfs: 12, cpi: 15, gdp: "2027-03-31" },
];
const ESTIMATED_UNTIL = "2027-12";

/** Where releases usually fall in a month whose dates haven't been announced. */
function usualReleases(month: string): { lfs: string; cpi: string; gdp: string } {
  const first = fromISODate(`${month}-01`);
  const [year, month0] = [first.getUTCFullYear(), first.getUTCMonth()];
  const friday = nthWeekdayOfMonth(year, month0, 5, 1);
  const last = utcDate(year, month0, lastDayOfMonth(year, month0));
  const weekend = { 6: -1, 0: -2 }[last.getUTCDay()] ?? 0;
  return {
    lfs: toISODate(friday.getUTCDate() < 4 ? addUtcDays(friday, 7) : friday),
    cpi: toISODate(nthWeekdayOfMonth(year, month0, 1, 3)),
    gdp: toISODate(addUtcDays(last, weekend)),
  };
}

function statcanEvents(): ScheduleEvent[] {
  const day = (month: string, date: number) => `${month}-${String(date).padStart(2, "0")}`;
  const announced = STATCAN_RELEASES.map(({ month, lfs, cpi, gdp }) => ({
    confidence: "scheduled" as const,
    lfs: day(month, lfs),
    cpi: day(month, cpi),
    gdp,
  }));
  const usual = [];
  let month = STATCAN_RELEASES.at(-1)!.month;
  while (month < ESTIMATED_UNTIL) {
    month = toISODate(addUtcMonths(fromISODate(`${month}-01`), 1)).slice(0, 7);
    usual.push({ confidence: "estimated" as const, ...usualReleases(month) });
  }
  return [...announced, ...usual].flatMap(({ confidence, lfs, cpi, gdp }) => [
    {
      date: lfs,
      itemKey: "ca-lfs",
      type: "ca-lfs",
      title: "Canada Labour Force Survey",
      confidence,
    },
    { date: cpi, itemKey: "ca-cpi", type: "ca-cpi", title: "Canada CPI release", confidence },
    { date: gdp, itemKey: "ca-gdp", type: "ca-gdp", title: "Canada GDP release", confidence },
  ]);
}

export const STATCAN_SCHEDULE: FixedSchedule = {
  id: "statcan",
  category: "macro-ca",
  label: "Statistics Canada",
  attribution: "Statistics Canada",
  confirmedThrough: "2027-03-31",
  asOf: "2026-12-30",
  events: statcanEvents(),
  items: [
    { key: "ca-cpi", label: "Canada CPI" },
    { key: "ca-gdp", label: "Canada GDP" },
    { key: "ca-lfs", label: "Labour Force Survey" },
  ],
};

export const FIXED_SCHEDULES: FixedSchedule[] = [FOMC_SCHEDULE, BOC_SCHEDULE, STATCAN_SCHEDULE];
