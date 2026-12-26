"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

import { ACTIVITY_EVENTS, createActiveTimer } from "@/lib/active-timer";
import { habitFor } from "@/lib/habits/paths";

/** Opening a page and leaving again isn't reading about something. */
const SHORTEST_READ_SECONDS = 5;

function save(event: object) {
  // Still arrives when the tab is closing. A record that gets lost isn't worth an error.
  navigator.sendBeacon(
    "/api/habits/events",
    new Blob([JSON.stringify(event)], { type: "application/json" })
  );
}

/** Notes portfolio checks and reading about a security. Mounted only while habits are on. */
export function HabitRecorder() {
  const pathname = usePathname();

  useEffect(() => {
    const habit = habitFor(pathname);
    if (!habit) return;

    const stop = new AbortController();
    const { signal } = stop;
    if (habit.kind === "portfolio") {
      // Coming back to a tab that was left open is another look.
      const look = () => {
        if (document.visibilityState === "visible") save({ kind: "PORTFOLIO_CHECK" });
      };
      look();
      document.addEventListener("visibilitychange", look, { signal });
      return () => stop.abort();
    }

    const { symbol } = habit;
    const timer = createActiveTimer();
    let seconds = 0;
    const active = () => timer.active(Date.now());
    const report = () => {
      seconds += timer.take(Date.now());
      if (seconds < SHORTEST_READ_SECONDS) return;
      save({ kind: "RESEARCH", symbol, seconds });
      seconds = 0;
    };
    if (document.visibilityState === "visible") active();
    for (const type of [...ACTIVITY_EVENTS, "scroll"]) {
      window.addEventListener(type, active, { signal, passive: true, capture: true });
    }
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.visibilityState === "visible") return active();
        timer.pause(Date.now());
        report();
      },
      { signal }
    );
    window.addEventListener("pagehide", report, { signal });
    return () => {
      stop.abort();
      report();
    };
  }, [pathname]);

  return null;
}
