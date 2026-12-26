"use client";

import { useEffect } from "react";

import type { DashboardData } from "@/components/features/dashboard/types";
import type { CalendarData } from "@/lib/calendar/get-calendar-events";
import type { InvestmentDashboardData } from "@/lib/investments/types";
import {
  buildCalendarSnapshot,
  buildDashboardSnapshot,
  buildHoldingsSnapshot,
  saveOfflineSnapshot,
} from "@/lib/pwa/offline-snapshots";

type Props =
  | { kind: "dashboard"; data: DashboardData }
  | { kind: "holdings"; data: InvestmentDashboardData }
  | { kind: "calendar"; data: CalendarData };

function save(props: Props) {
  if (props.kind === "dashboard") {
    return saveOfflineSnapshot("dashboard", buildDashboardSnapshot(props.data));
  }
  if (props.kind === "holdings") {
    return saveOfflineSnapshot("holdings", buildHoldingsSnapshot(props.data));
  }
  return saveOfflineSnapshot("calendar", buildCalendarSnapshot(props.data));
}

/** Saves a locked copy of the page, if the person turned offline copies on. */
export function OfflineSnapshotWriter(props: Props) {
  useEffect(() => {
    // Private windows can refuse storage. The page itself works without it.
    save(props).catch(() => undefined);
  }, [props]);

  return null;
}
