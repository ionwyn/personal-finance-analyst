// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  return url;
});

import { prisma } from "@/lib/prisma";

import { MarketDataService } from "./service";
import type { MarketDataProvider, MarketQuote, PricePoint } from "./types";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function quote(symbol: string, price: number): MarketQuote {
  return {
    symbol,
    currency: "CAD",
    price,
    change: 1,
    changePct: 0.5,
    open: null,
    prevClose: null,
    dayHigh: null,
    dayLow: null,
    high52w: null,
    low52w: null,
    volume: 12.5,
    avgVolume: null,
    marketCap: null,
    fetchedAt: new Date().toISOString(),
  };
}

const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS).toISOString().slice(0, 10);
const point = (days: number, close: number): PricePoint => ({
  date: daysAgo(days),
  close,
  open: null,
  high: null,
  low: null,
  volume: null,
});

/** A provider where nothing has been answered yet. Each test says what it knows. */
function makeProvider() {
  return {
    getQuotes: vi.fn<MarketDataProvider["getQuotes"]>(async () => []),
    getTimeSeriesRange: vi.fn<MarketDataProvider["getTimeSeriesRange"]>(async () => []),
    getFundamentals: vi.fn<MarketDataProvider["getFundamentals"]>(async () => null),
    getProfile: vi.fn<MarketDataProvider["getProfile"]>(async () => null),
    getNews: vi.fn<MarketDataProvider["getNews"]>(async () => []),
    getEvents: vi.fn<MarketDataProvider["getEvents"]>(async () => null),
    getAnalyst: vi.fn<MarketDataProvider["getAnalyst"]>(async () => null),
    getDividends: vi.fn<MarketDataProvider["getDividends"]>(async () => []),
    searchSymbols: vi.fn<MarketDataProvider["searchSymbols"]>(async () => []),
  } satisfies MarketDataProvider;
}

const down = async () => {
  throw new Error("The provider is down");
};

describe.skipIf(!databaseUrl)("saved market data", () => {
  // Market data isn't kept per person, so each test brings symbols nobody else uses.
  let symbol: string;
  let provider: ReturnType<typeof makeProvider>;
  let service: MarketDataService;
  const used: string[] = [];
  const newSymbol = () => {
    const made = `T${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
    used.push(made);
    return made;
  };

  beforeEach(() => {
    symbol = newSymbol();
    provider = makeProvider();
    service = new MarketDataService(provider);
  });

  afterAll(async () => {
    const where = { symbol: { in: used } };
    await prisma.marketQuote.deleteMany({ where });
    await prisma.marketProfile.deleteMany({ where });
    await prisma.marketPriceDay.deleteMany({ where });
    await prisma.marketNews.deleteMany({ where });
    await prisma.marketEvents.deleteMany({ where });
    await prisma.marketAnalyst.deleteMany({ where });
    await prisma.marketDividend.deleteMany({ where });
    await prisma.marketIntelFetch.deleteMany({ where });
    await prisma.$disconnect();
  });

  const ageQuote = (ms: number) =>
    prisma.$executeRaw`UPDATE "MarketQuote" SET "updatedAt" = ${new Date(Date.now() - ms)} WHERE "symbol" = ${symbol}`;
  const forgetAsking = () => prisma.marketIntelFetch.deleteMany({ where: { symbol } });

  it("asks for every price in one request and saves them", async () => {
    const other = newSymbol();
    provider.getQuotes.mockImplementation(async (symbols) => symbols.map((s) => quote(s, 10)));

    expect((await service.getQuotes([symbol, other, symbol])).map((q) => q?.price)).toEqual([
      10, 10, 10,
    ]);
    expect(provider.getQuotes.mock.calls).toEqual([[[symbol, other]]]);

    // Saved, so nobody is asked again.
    expect((await service.getQuotes([other, symbol])).map((q) => q?.symbol)).toEqual([
      other,
      symbol,
    ]);
    expect(provider.getQuotes).toHaveBeenCalledOnce();
  });

  it("keeps the last price when a new one can't be had, and doesn't ask at every visit", async () => {
    provider.getQuotes.mockResolvedValueOnce([quote(symbol, 42)]);
    await service.getQuote(symbol);
    await ageQuote(2 * HOUR_MS);

    provider.getQuotes.mockImplementation(down);
    expect((await service.getQuote(symbol))?.price).toBe(42);
    expect((await service.getQuote(symbol))?.price).toBe(42);
    expect(provider.getQuotes).toHaveBeenCalledTimes(2);

    await forgetAsking();
    provider.getQuotes.mockResolvedValueOnce([quote(symbol, 43)]);
    expect((await service.getQuote(symbol))?.price).toBe(43);
  });

  it("has no quote for something without a price, also when a zero was saved earlier", async () => {
    await prisma.marketQuote.create({ data: { symbol, price: 0, fetchedAt: new Date() } });
    expect(await service.getQuote(symbol)).toBeNull();
  });

  it("remembers that there was nothing to find", async () => {
    for (let visit = 0; visit < 2; visit += 1) {
      const data = await service.getPositionMarketData(symbol);
      expect(data).toMatchObject({ quote: null, analyst: null, dividends: [], news: [] });
    }
    for (const ask of [
      provider.getQuotes,
      provider.getProfile,
      provider.getFundamentals,
      provider.getTimeSeriesRange,
      provider.getNews,
      provider.getEvents,
      provider.getAnalyst,
      provider.getDividends,
    ]) {
      expect(ask).toHaveBeenCalledOnce();
    }
  });

  it("keeps showing what it had about a company while the provider is down", async () => {
    const old = new Date(Date.now() - 30 * DAY_MS);
    await prisma.marketProfile.create({
      data: {
        symbol,
        sector: "Technology",
        beta: 1.5,
        fetchedAt: old,
        profileFetchedAt: old,
        fundamentalsFetchedAt: old,
      },
    });
    await prisma.marketNews.create({
      data: { symbol, title: "Old news", relevance: "high", tag: "NEWS", fetchedAt: old },
    });
    await prisma.marketAnalyst.create({ data: { symbol, targetMean: 100, fetchedAt: old } });
    await prisma.$executeRaw`UPDATE "MarketAnalyst" SET "updatedAt" = ${old} WHERE "symbol" = ${symbol}`;
    await prisma.marketEvents.create({
      data: { symbol, nextEarnings: new Date("2030-01-02T00:00:00Z"), fetchedAt: old },
    });
    await prisma.$executeRaw`UPDATE "MarketEvents" SET "updatedAt" = ${old} WHERE "symbol" = ${symbol}`;
    await prisma.marketPriceDay.create({
      data: { symbol, date: daysAgo(3), close: 9, fetchedAt: old },
    });
    for (const ask of Object.values(provider)) ask.mockImplementation(down);

    const data = await service.getPositionMarketData(symbol);
    expect(data).toMatchObject({
      profile: { sector: "Technology" },
      fundamentals: { beta: 1.5 },
      news: [{ title: "Old news" }],
      analyst: { targetMean: 100 },
      events: { nextEarnings: "2030-01-02T00:00:00.000Z" },
      series: [{ close: 9 }],
    });
  });

  it("forgets old dates when the provider says there are none", async () => {
    await prisma.marketEvents.create({
      data: { symbol, nextEarnings: new Date("2030-01-02T00:00:00Z"), fetchedAt: new Date(0) },
    });
    await prisma.$executeRaw`UPDATE "MarketEvents" SET "updatedAt" = ${new Date(0)} WHERE "symbol" = ${symbol}`;
    provider.getEvents.mockResolvedValue(null);
    expect((await service.getEvents(symbol))?.nextEarnings ?? null).toBeNull();
    expect((await prisma.marketEvents.findUnique({ where: { symbol } }))?.nextEarnings).toBeNull();
  });

  describe("price history", () => {
    const range = () => ({ startDate: daysAgo(400), endDate: daysAgo(0) });
    const age = (ms: number) =>
      prisma.marketPriceDay.updateMany({
        where: { symbol },
        data: { fetchedAt: new Date(Date.now() - ms) },
      });

    it("isn't fetched again and again for something listed only recently", async () => {
      provider.getTimeSeriesRange.mockResolvedValue([point(60, 10), point(1, 11)]);
      expect(await service.getTimeSeriesRange(symbol, range())).toHaveLength(2);
      expect(await service.getTimeSeriesRange(symbol, range())).toHaveLength(2);
      expect(provider.getTimeSeriesRange).toHaveBeenCalledOnce();
    });

    it("asks only for the latest days when it has the rest", async () => {
      provider.getTimeSeriesRange.mockResolvedValueOnce([
        point(399, 5),
        point(3, 10),
        point(2, 10.5),
      ]);
      await service.getTimeSeriesRange(symbol, range());
      await age(5 * HOUR_MS);

      provider.getTimeSeriesRange.mockResolvedValueOnce([
        point(3, 10),
        point(2, 10.6),
        point(1, 11),
      ]);
      const series = await service.getTimeSeriesRange(symbol, range());
      expect(series.map((p) => p.close)).toEqual([5, 10, 10.6, 11]);
      const [, asked] = provider.getTimeSeriesRange.mock.calls[1]!;
      expect(asked.startDate > daysAgo(20)).toBe(true);
    });

    it("starts over after a split, because earlier prices change too", async () => {
      provider.getTimeSeriesRange.mockResolvedValueOnce([
        point(399, 100),
        point(3, 200),
        point(2, 204),
      ]);
      await service.getTimeSeriesRange(symbol, range());
      await age(5 * HOUR_MS);

      provider.getTimeSeriesRange
        .mockResolvedValueOnce([point(3, 100), point(2, 102), point(1, 103)])
        .mockResolvedValueOnce([point(399, 50), point(3, 100), point(2, 102), point(1, 103)]);
      const series = await service.getTimeSeriesRange(symbol, range());
      expect(series.map((p) => p.close)).toEqual([50, 100, 102, 103]);
    });
  });

  it("looks up a company's name once", async () => {
    provider.searchSymbols.mockResolvedValue([
      { symbol, name: "Test Company", exchange: null, type: null },
    ]);
    expect(await service.getName(symbol)).toBe("Test Company");
    expect(await service.getName(symbol)).toBe("Test Company");
    expect(provider.searchSymbols).toHaveBeenCalledOnce();

    // The profile has no name of its own, and must not take this one away.
    provider.getProfile.mockResolvedValue({
      symbol,
      name: null,
      sector: "Energy",
      industry: null,
      country: null,
      description: null,
      fetchedAt: new Date().toISOString(),
    });
    await service.getProfile(symbol);
    expect(await service.getName(symbol)).toBe("Test Company");
  });
});
