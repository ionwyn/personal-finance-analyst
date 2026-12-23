"use client";

import { useEffect } from "react";

import { isoDayInAppZone } from "@/lib/app-day";
import { TIME_ZONE_COOKIE } from "@/lib/time-zone-cookie";

/**
 * Tells the server which timezone this browser is in, so "today" and "this month" are
 * the visitor's own. `zone` and `day` are what the server used for this page. When that
 * was the wrong day the page reloads once: a refresh would leave the date fields that
 * are already filled in on the old day.
 */
export function TimeZoneSync({ zone, day }: { zone: string | undefined; day: string }) {
  useEffect(() => {
    const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!here || here === zone) return;

    const cookie = `${TIME_ZONE_COOKIE}=${encodeURIComponent(here)}`;
    const isSaved = () => document.cookie.split("; ").includes(cookie);
    // Already told, so telling it again won't help.
    if (isSaved()) return;

    const secure = window.location.protocol === "https:" ? "; secure" : "";
    document.cookie = `${cookie}; path=/; max-age=31536000; samesite=lax${secure}`;
    // With cookies blocked, reloading would go on forever.
    if (isSaved() && isoDayInAppZone(new Date(), here) !== day) window.location.reload();
  }, [zone, day]);

  return null;
}
