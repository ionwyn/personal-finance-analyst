"use client";

import clsx from "clsx";

import { addUtcDays, fromISODate, type ISODate } from "@/lib/calendar/dates";
import {
  isPaidByDate,
  LAST_DAY,
  type Payday,
  type PayFrequency,
  paydaysBetween,
  payRuleFrom,
  type WeekendRule,
} from "@/lib/cycles/pay-rule";
import { formatUtcDay } from "@/lib/app-day";

import { INPUT_STYLE, LABEL_STYLE } from "./settings-form";
import styles from "./settings.module.scss";

const FREQUENCIES: { id: PayFrequency; label: string; hint: string }[] = [
  { id: "weekly", label: "Weekly", hint: "Same day every week" },
  { id: "biweekly", label: "Every two weeks", hint: "26 paydays a year" },
  { id: "semimonthly", label: "Twice a month", hint: "On two set dates" },
  { id: "monthly", label: "Monthly", hint: "On one set date" },
];

const USUAL_DAYS: Partial<Record<PayFrequency, number[]>> = {
  semimonthly: [15, LAST_DAY],
  monthly: [LAST_DAY],
};

const WEEKENDS: { id: WeekendRule; label: string }[] = [
  { id: "before", label: "The Friday before" },
  { id: "after", label: "The Monday after" },
  { id: "none", label: "That same day" },
];

function dayLabel(day: number): string {
  if (day === LAST_DAY) return "Last day of the month";
  const ending = day % 10 === 1 && day !== 11 ? "st" : day % 10 === 2 && day !== 12 ? "nd" : "";
  return `${day}${ending || (day % 10 === 3 && day !== 13 ? "rd" : "th")}`;
}

/** What's missing or wrong, or null when it can be saved. */
export function paydayProblem(value: Payday): string | null {
  if (!isPaidByDate(value.payFrequency)) {
    return value.lastPaycheckDate ? null : "Pick a day you were paid.";
  }
  return new Set(value.payDays).size < value.payDays.length ? "Pick two different dates." : null;
}

/** The part of a settings update that says when payday is. */
export function paydayUpdate(value: Payday) {
  // The date only matters for weekly and every two weeks, so an old one stays put.
  return isPaidByDate(value.payFrequency) ? { ...value, lastPaycheckDate: undefined } : value;
}

function nextPaydays(value: Payday, today: ISODate): Date[] {
  if (!isPaidByDate(value.payFrequency) && !value.lastPaycheckDate) return [];
  const rule = payRuleFrom({
    ...value,
    lastPaycheckDate: value.lastPaycheckDate ? fromISODate(value.lastPaycheckDate) : null,
  });
  const from = addUtcDays(fromISODate(today), 1);
  return paydaysBetween(rule, from, addUtcDays(from, 130)).slice(0, 3);
}

export function PaydayFields({
  value,
  today,
  onChange,
}: {
  value: Payday;
  today: ISODate;
  onChange: (value: Payday) => void;
}) {
  const next = nextPaydays(value, today);

  function pick(payFrequency: PayFrequency) {
    if (payFrequency === value.payFrequency) return;
    onChange({ ...value, payFrequency, payDays: USUAL_DAYS[payFrequency] ?? [] });
  }

  return (
    <>
      <div className={styles.payFreqGrid} role="group" aria-label="How often you're paid">
        {FREQUENCIES.map((frequency) => (
          <button
            key={frequency.id}
            type="button"
            aria-pressed={value.payFrequency === frequency.id}
            className={clsx(styles.payFreqCard, value.payFrequency === frequency.id && styles.on)}
            onClick={() => pick(frequency.id)}
          >
            <div className={styles.payFreqLabel}>{frequency.label}</div>
            <div className={styles.payFreqHint}>{frequency.hint}</div>
          </button>
        ))}
      </div>

      <div className={styles.payCycleFields} style={{ marginTop: 14 }}>
        {isPaidByDate(value.payFrequency) ? (
          <>
            {value.payDays.map((day, i) => (
              <label key={i} style={LABEL_STYLE}>
                {value.payDays.length === 1 ? "Payday" : i === 0 ? "First payday" : "Second payday"}
                <select
                  value={day}
                  onChange={(e) =>
                    onChange({
                      ...value,
                      payDays: value.payDays.map((old, j) =>
                        j === i ? Number(e.target.value) : old
                      ),
                    })
                  }
                  style={INPUT_STYLE}
                >
                  {Array.from({ length: LAST_DAY }, (_, d) => d + 1).map((d) => (
                    <option key={d} value={d}>
                      {dayLabel(d)}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <label style={LABEL_STYLE}>
              If that&rsquo;s a weekend, you&rsquo;re paid
              <select
                value={value.payWeekendRule}
                onChange={(e) =>
                  onChange({ ...value, payWeekendRule: e.target.value as WeekendRule })
                }
                style={INPUT_STYLE}
              >
                {WEEKENDS.map((rule) => (
                  <option key={rule.id} value={rule.id}>
                    {rule.label}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : (
          <label style={LABEL_STYLE}>
            A recent payday
            <input
              type="date"
              value={value.lastPaycheckDate ?? ""}
              onChange={(e) => onChange({ ...value, lastPaycheckDate: e.target.value || null })}
              style={{ ...INPUT_STYLE, fontFamily: "var(--font-mono)" }}
            />
          </label>
        )}
      </div>

      {next.length > 0 ? (
        <p className={styles.nextPaydays}>
          Next paydays:{" "}
          <strong>
            {next
              .map((day) => formatUtcDay(day, { weekday: "short", month: "short", day: "numeric" }))
              .join(" · ")}
          </strong>
        </p>
      ) : null}
    </>
  );
}
