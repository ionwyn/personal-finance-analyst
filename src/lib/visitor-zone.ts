import { AsyncLocalStorage } from "node:async_hooks";
import { cookies, headers } from "next/headers";

import { appToday, isTimeZone, setVisitorZoneSource } from "@/lib/app-day";
import { TIME_ZONE_COOKIE } from "@/lib/time-zone-cookie";

const zones = new AsyncLocalStorage<string>();
setVisitorZoneSource(() => zones.getStore());

/**
 * Run `work` with "today" meaning today where the visitor is. Everything it calls is
 * covered, so loaders don't need to be told. The browser's own answer wins; Vercel's
 * guess from the network address covers the first visit, before there is one.
 */
export async function inVisitorZone<T>(work: () => T | Promise<T>): Promise<T> {
  const [cookieJar, requestHeaders] = await Promise.all([cookies(), headers()]);
  const zone = [
    cookieJar.get(TIME_ZONE_COOKIE)?.value,
    requestHeaders.get("x-vercel-ip-timezone"),
  ].find(isTimeZone);
  return inZone(zone, work);
}

/** Run `work` with "today" meaning today in this timezone, for work that no visitor asked for. */
export const inZone = <T>(zone: string | undefined, work: () => T): T =>
  isTimeZone(zone) ? zones.run(zone, work) : work();

/** Today's calendar day where the visitor is. */
export const visitorToday = () => inVisitorZone(() => appToday());
