import { describe, expect, it } from "vitest";

import { transactionsHref } from "./transactions-href";

describe("transactionsHref", () => {
  it("carries the filters, whatever someone named their category", () => {
    const href = transactionsHref({
      from: "2026-12-01",
      to: "2026-12-28",
      category: "Kids & pets",
      bucket: "spending",
    });
    const { pathname, searchParams } = new URL(href, "http://localhost");
    expect(pathname).toBe("/app/transactions");
    expect(Object.fromEntries(searchParams)).toEqual({
      from: "2026-12-01",
      to: "2026-12-28",
      category: "Kids & pets",
      bucket: "spending",
    });
  });
});
