import { describe, expect, it } from "vitest";

import { sortedByLabel } from "./types";

describe("sortedByLabel", () => {
  it("says the order in words", () => {
    expect(sortedByLabel("symbol", "asc")).toBe("SORTED BY SYMBOL, A TO Z");
    expect(sortedByLabel("mvCAD", "desc")).toBe("SORTED BY MARKET VALUE, HIGHEST FIRST");
    expect(sortedByLabel("mvCAD", "asc")).toBe("SORTED BY MARKET VALUE, LOWEST FIRST");
  });
});
