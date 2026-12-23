"use client";

import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";

import { normalizePath } from "@/lib/telemetry/paths";

/**
 * Page-view and web-vitals reporting on Vercel. URLs here can carry search text,
 * amounts and ticker symbols, so only the shape of the route is ever sent.
 */
function scrub<T extends { url: string }>(event: T): T {
  const url = new URL(event.url, window.location.origin);
  return { ...event, url: `${url.origin}${normalizePath(url.pathname)}` };
}

export function VercelInsights() {
  return (
    <>
      <SpeedInsights beforeSend={scrub} />
      <Analytics beforeSend={scrub} />
    </>
  );
}
