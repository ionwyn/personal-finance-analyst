"use client";

import { usePathname } from "next/navigation";
import { useReportWebVitals } from "next/web-vitals";
import { useEffect } from "react";

import { flush, setTrackingEnabled, track } from "@/lib/telemetry/client";
import { WEB_VITALS, type WebVitalName } from "@/lib/telemetry/events";

// Stable reference: useReportWebVitals re-subscribes when its callback changes.
function reportVital(metric: { name: string; value: number }) {
  if (!(WEB_VITALS as readonly string[]).includes(metric.name)) return;
  track("web_vital", {
    metric: metric.name as WebVitalName,
    // CLS is a small unitless score; the rest are milliseconds.
    value:
      metric.name === "CLS" ? Math.round(metric.value * 1000) / 1000 : Math.round(metric.value),
  });
}

/** Records page views and page speed. Mounted only when the user allows it. */
export function UsageTracker() {
  const pathname = usePathname();

  useEffect(() => {
    setTrackingEnabled(true);
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      flush();
      setTrackingEnabled(false);
    };
  }, []);

  useEffect(() => {
    track("page_view", {});
  }, [pathname]);

  useReportWebVitals(reportVital);
  return null;
}
