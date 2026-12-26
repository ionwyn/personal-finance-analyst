import type { Route } from "next";

const OWN_PAGES = /^\/(app|admin|docs|setup\/finish)(\/|$)/;
const ANY_ORIGIN = "https://app.invalid";

/** Where to go after signing in. Anything but one of the app's own pages becomes the dashboard. */
export function safeNextPath(next: unknown): Route {
  if (typeof next === "string" && URL.canParse(next, ANY_ORIGIN)) {
    const { origin, pathname } = new URL(next, ANY_ORIGIN);
    if (origin === ANY_ORIGIN && OWN_PAGES.test(pathname)) return pathname as Route;
  }
  return "/app";
}
