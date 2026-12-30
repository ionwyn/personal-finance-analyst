import { describe, expect, it } from "vitest";

import { sortedByLabel } from "./types";

describe("sortedByLabel", () => {
  it("says the order in words", () => {
    expect(sortedByLabel("symbol", "asc")).toBe("Sorted by symbol, A to Z");
    expect(sortedByLabel("mvCAD", "desc")).toBe("Sorted by market value, highest first");
    expect(sortedByLabel("mvCAD", "asc")).toBe("Sorted by market value, lowest first");
  });
});
