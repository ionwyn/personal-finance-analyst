import { describe, expect, it } from "vitest";

import {
  isOpenPage,
  navEntriesFor,
  pageLabelsFor,
  phoneNavFor,
  type NavAudience,
} from "./nav-items";

const AUDIENCES: NavAudience[] = [
  { mode: "demo" },
  { mode: "private" },
  { mode: "private", isStaff: true },
];

describe("the phone's menu", () => {
  it.each(AUDIENCES)("reaches every page exactly once for %o", (audience) => {
    const { bar, more } = phoneNavFor(audience);
    const reached = [...bar, ...more.flatMap((section) => section.entries)].map((e) => e.key);
    expect(reached.sort()).toEqual(
      navEntriesFor(audience)
        .map((e) => e.key)
        .sort()
    );
  });

  it("keeps the most-used pages in the bar, in this order", () => {
    const { bar } = phoneNavFor({ mode: "demo" });
    expect(bar.map((e) => e.label)).toEqual(["Home", "Activity", "Payday", "Investing"]);
  });

  it("leaves out of the demo what needs someone signed in", () => {
    const pages = navEntriesFor({ mode: "demo" }).map((e) => e.key);
    expect(pages).not.toContain("supply-chain");
    expect(pages).not.toContain("habits");
  });

  it("offers Admin only to staff", () => {
    const pages = (audience: NavAudience) =>
      phoneNavFor(audience).more.flatMap((section) => section.entries.map((e) => e.key));
    expect(pages({ mode: "private" })).not.toContain("admin");
    expect(pages({ mode: "private", isStaff: true })).toContain("admin");
  });
});

describe("isOpenPage", () => {
  it("counts sub-pages, except for the dashboard, which every page is under", () => {
    expect(isOpenPage("/app/portfolio/AAPL", "/app/portfolio")).toBe(true);
    expect(isOpenPage("/app/portfolios", "/app/portfolio")).toBe(false);
    expect(isOpenPage("/app", "/app?home=1")).toBe(true);
    expect(isOpenPage("/app/calendar", "/app?home=1")).toBe(false);
  });
});

describe("the path at the top of a page", () => {
  it("names the menu section the page is in", () => {
    expect(pageLabelsFor("/app/budgets")).toEqual(["Banking", "Budgets & Goals"]);
    expect(pageLabelsFor("/app/portfolio/AAPL")).toEqual(["Investing", "Portfolio"]);
    expect(pageLabelsFor("/app")).toEqual(["Workspace", "Dashboard"]);
  });
});
