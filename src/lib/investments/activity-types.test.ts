import { describe, expect, it } from "vitest";

import { ledgerEventName } from "./activity-types";

describe("ledgerEventName", () => {
  it("prefers the name of the exact kind", () => {
    expect(ledgerEventName("LegacyCorporateAction", "SPLIT")).toBe("Share split");
    expect(ledgerEventName("LegacyCorporateAction", "MERGER")).toBe("Company change");
  });

  it("puts a kind it doesn't know into words", () => {
    expect(ledgerEventName("StockLendingFee", null)).toBe("Stock lending fee");
  });
});
