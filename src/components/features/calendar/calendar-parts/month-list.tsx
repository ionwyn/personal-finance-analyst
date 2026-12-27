"use client";

import { useEffect, useRef } from "react";

import { Button } from "@/components/ui";
import type { CalendarEvent } from "@/lib/calendar/types";

import { DayEvents } from "./day-detail";
import { dayLabel } from "./shared";

/**
 * What's on each day, written out, for phones: a day in the grid is too narrow there for
 * more than dots. It starts at the day that was tapped, or else at today.
 */
export function MonthList({
  days,
  eventsFor,
  start,
  picked,
  today,
  onStart,
}: {
  /** Every day in the grid, in order. */
  days: string[];
  eventsFor: (iso: string) => CalendarEvent[];
  start: string;
  /** The day that was tapped, if any. */
  picked: string | null;
  today: string;
  onStart: (iso: string) => void;
}) {
  const first = useRef<HTMLElement>(null);

  // The list is under the month, so a tapped day can still be below the screen.
  useEffect(() => {
    if (!picked) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    first.current?.scrollIntoView({ block: "nearest", behavior: calm ? "auto" : "smooth" });
  }, [picked]);

  // A day that was asked for is listed even when nothing happens on it.
  const listed = days.filter((iso) => iso === start || eventsFor(iso).length > 0);
  const shown = listed.filter((iso) => iso >= start);
  const hasEarlier = shown.length < listed.length;

  return (
    <div className="cal-list">
      {hasEarlier ? (
        <Button size="sm" onClick={() => onStart(listed[0])}>
          Show earlier days
        </Button>
      ) : null}
      {shown.map((iso, index) => (
        <section key={iso} ref={index === 0 ? first : undefined} className="cal-detail">
          <h2 className="cal-detail-head cal-detail-title">
            {dayLabel(iso)}
            {iso === today ? <span className="cal-list-today">Today</span> : null}
          </h2>
          <DayEvents events={eventsFor(iso)} />
        </section>
      ))}
    </div>
  );
}
