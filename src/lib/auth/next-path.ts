import type { Route } from "next";

const OWN_PAGES = /^\/(app|admin|docs|setup\/finish)(\/|$)/;
const ANY_ORIGIN = "https://app.invalid";

/** The only thing kept after the path. The rest can hold what someone searched for. */
const SETTINGS_SECTION = /^\?s=[a-z-]+$/;

/** Where to go after signing in. Anything but one of the app's own pages becomes the dashboard. */
export function safeNextPath(next: unknown): Route {
  if (typeof next === "string" && URL.canParse(next, ANY_ORIGIN)) {
    const { origin, pathname, search } = new URL(next, ANY_ORIGIN);
    if (origin === ANY_ORIGIN && OWN_PAGES.test(pathname)) {
      return `${pathname}${SETTINGS_SECTION.test(search) ? search : ""}` as Route;
    }
  }
  return "/app";
}
