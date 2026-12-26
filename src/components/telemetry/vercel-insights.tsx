"use client";

import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";

import { isTrackingEnabled } from "@/lib/telemetry/client";
import { isPrivatePage, normalizePath } from "@/lib/telemetry/contract/paths";

/**
 * Page-view and web-vitals reporting on Vercel. URLs here can carry search text,
 * amounts and ticker symbols, so only the shape of the route is ever sent.
 *
 * Mounted only with consent. Vercel's scripts stay in the page after this unmounts,
 * so each event is checked as well: returning null drops it.
 */
function scrub<T extends { url: string }>(event: T): T | null {
  const url = new URL(event.url, window.location.origin);
  if (!isTrackingEnabled() || isPrivatePage(url.pathname)) return null;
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
