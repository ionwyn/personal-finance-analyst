import { describe, expect, it } from "vitest";

import { checkFigures } from "@/lib/assistant/grounding";

const data =
  "- Spend: CAD 1,234.56\n- Income: CAD 5,000.00\n- Savings rate: 75.3%\n- 2026-12-19: 12 tx";

describe("figure check", () => {
  it("accepts figures quoted from the data, in any currency style", () => {
    expect(checkFigures("You spent **CAD 1,234.56** of $5,000 and kept 75.3%.", [data])).toEqual({
      matched: 3,
      unmatched: [],
    });
  });

  it("flags figures the model came up with", () => {
    expect(checkFigures("You kept $3,765.44, about 40% of income.", [data]).unmatched).toEqual([
      "$3,765.44",
      "40%",
    ]);
  });

  it("allows honest rounding, but not a different number", () => {
    const ok = (answer: string) => checkFigures(answer, [data]).unmatched.length === 0;
    expect(ok("about $1,235")).toBe(true);
    expect(ok("about $1,200")).toBe(true);
    expect(ok("about $1.2k")).toBe(true);
    expect(ok("about 75%")).toBe(true);
    expect(ok("about $1,300")).toBe(false);
    expect(ok("exactly $1,234.99")).toBe(false);
    expect(ok("about $6,000")).toBe(false);
  });

  it("doesn't mistake dates for amounts", () => {
    expect(checkFigures("That's $2,026.", [data]).unmatched).toEqual(["$2,026"]);
    expect(checkFigures("That's $19.00.", [data]).unmatched).toEqual(["$19.00"]);
  });

  it("counts a repeated figure once, and an answer without figures as nothing", () => {
    expect(checkFigures("$5,000 is $5,000.", [data]).matched).toBe(1);
    expect(checkFigures("I don't have that data.", [data])).toEqual({ matched: 0, unmatched: [] });
  });

  it("accepts a figure from the question itself", () => {
    expect(checkFigures("Yes, $800 fits.", [data, "Can I afford $800?"]).unmatched).toEqual([]);
  });
});
