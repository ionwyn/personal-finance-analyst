import { describe, expect, it } from "vitest";

import { merchantHref, parseAmountQuery, searchResultsHref, transactionHref } from "./shared";

describe("parseAmountQuery", () => {
  it("parses plain and formatted amounts as a positive magnitude", () => {
    expect(parseAmountQuery("184.20")).toBe(184.2);
    expect(parseAmountQuery("$1,200")).toBe(1200);
    expect(parseAmountQuery("-45")).toBe(45);
    expect(parseAmountQuery(" 12.5 ")).toBe(12.5);
  });

  it("rejects text, zero and over-precise values", () => {
    expect(parseAmountQuery("7-eleven")).toBeNull();
    expect(parseAmountQuery("costco")).toBeNull();
    expect(parseAmountQuery("0")).toBeNull();
    expect(parseAmountQuery("1.234")).toBeNull();
    expect(parseAmountQuery("")).toBeNull();
  });
});

describe("result hrefs", () => {
  it("pins a transaction link to its own day", () => {
    const href = transactionHref({ name: "Costco", date: new Date("2026-10-28T00:00:00Z") });
    const params = new URL(href, "http://x").searchParams;
    expect(params.get("q")).toBe("Costco");
    expect(params.get("from")).toBe("2026-10-28");
    expect(params.get("to")).toBe("2026-10-28");
  });

  it("widens merchant links to all history", () => {
    const params = new URL(merchantHref("Tim Hortons & Co"), "http://x").searchParams;
    expect(params.get("q")).toBe("Tim Hortons & Co");
    expect(params.get("from")).toBe("2000-01-01");
    // The page fills in today, in the person's own timezone.
    expect(params.get("to")).toBeNull();
  });

  it("encodes the results-page query", () => {
    expect(searchResultsHref("a&b")).toBe("/app/search?q=a%26b");
  });
});
