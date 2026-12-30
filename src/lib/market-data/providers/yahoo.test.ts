import { describe, expect, it, vi } from "vitest";

const quote = vi.hoisted(() => vi.fn());
vi.mock("yahoo-finance2", () => ({
  default: class {
    quote = quote;
  },
}));

import { toYahooSymbol, YahooFinanceProvider } from "./yahoo";

describe("prices", () => {
  it("come from one request, under our own symbols, without what has no price", async () => {
    quote.mockResolvedValue([
      { symbol: "BRK-B", currency: "USD", regularMarketPrice: 500, regularMarketChange: -2 },
      { symbol: "GONE", currency: "USD" },
    ]);
    const quotes = await new YahooFinanceProvider().getQuotes(["BRK.B", "GONE", "UNKNOWN"]);

    expect(quote).toHaveBeenCalledOnce();
    expect(quote.mock.calls[0]![0]).toEqual(["BRK-B", "GONE", "UNKNOWN"]);
    expect(quotes).toEqual([expect.objectContaining({ symbol: "BRK.B", price: 500, change: -2 })]);
  });

  it("are missing, and not zero, when Yahoo can't be reached", async () => {
    quote.mockRejectedValue(new Error("down"));
    await expect(new YahooFinanceProvider().getQuotes(["AAPL"])).rejects.toThrow("down");
  });
});

describe("toYahooSymbol", () => {
  it("distinguishes share classes from Canadian exchange suffixes", () => {
    expect(toYahooSymbol("BRK.B")).toBe("BRK-B");
    expect(toYahooSymbol("HPS.A.TO")).toBe("HPS-A.TO");
    expect(toYahooSymbol("ABR.V")).toBe("ABR.V");
    expect(toYahooSymbol("QTIP.NE")).toBe("QTIP.NE");
    expect(toYahooSymbol("VFV.TO")).toBe("VFV.TO");
  });
});
