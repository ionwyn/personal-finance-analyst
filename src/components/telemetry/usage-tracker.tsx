"use client";

import { usePathname } from "next/navigation";
import { useReportWebVitals } from "next/web-vitals";
import { useEffect, useRef } from "react";

import { type Capture, startCapture } from "@/lib/telemetry/capture";
import { flush, setTrackingEnabled, track } from "@/lib/telemetry/client";
import { WEB_VITALS, type WebVitalName } from "@/lib/telemetry/contract/events";

/**
 * These describe one full page load, and some arrive only as the visit ends. By then
 * the person may be several pages further on.
 */
function loadedPath() {
  const [load] = performance.getEntriesByType("navigation");
  return load ? new URL(load.name).pathname : window.location.pathname;
}

// Stable reference: useReportWebVitals re-subscribes when its callback changes.
function reportVital(metric: { name: string; value: number }) {
  if (!(WEB_VITALS as readonly string[]).includes(metric.name)) return;
  // CLS is a small unitless score; the rest are milliseconds.
  const value =
    metric.name === "CLS" ? Math.round(metric.value * 1000) / 1000 : Math.round(metric.value);
  track("web_vital", { metric: metric.name as WebVitalName, value }, loadedPath());
}

/** Records how the app is used. Mounted only with consent. */
export function UsageTracker() {
  const pathname = usePathname();
  const capture = useRef<Capture | null>(null);

  useEffect(() => {
    setTrackingEnabled(true);
    capture.current = startCapture();
    return () => {
      capture.current?.stop();
      capture.current = null;
      flush();
      setTrackingEnabled(false);
    };
  }, []);

  useEffect(() => {
    capture.current?.pageOpened(pathname);
  }, [pathname]);

  useReportWebVitals(reportVital);
  return null;
}
