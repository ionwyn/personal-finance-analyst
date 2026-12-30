import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { appToday } from "@/lib/app-day";
import { logger, safeError } from "@/lib/logger";
import { ASK_AGAIN_FOR_PRICES_MS, askedRecently, noteAsked } from "./asked";
import { recordMarketDataCache, type MarketDataCacheKind } from "./stats";
import type {
  AnalystConsensus,
  DividendPayment,
  HistoricalDateRange,
  MarketDataProvider,
  MarketEvents,
  MarketQuote,
  NewsItem,
  NewsRelevance,
  NewsTag,
  PricePoint,
  RankedNewsItem,
  SecurityFundamentals,
  SecurityProfile,
  SymbolSearchResult,
} from "./types";

// ─── Cache TTLs ───────────────────────────────────────────────────────────
const TTL = {
  quote: 60 * 60 * 1000, // 1 hour  — prices
  profile: 7 * 24 * 60 * 60 * 1000, // 7 days  — sector/industry/fundamentals
  series: 4 * 60 * 60 * 1000, // 4 hours — add today's close when market closed
  news: 30 * 60 * 1000, // 30 min  — headlines
  events: 24 * 60 * 60 * 1000, // 24 hours — earnings/dividend dates
  analyst: 24 * 60 * 60 * 1000, // 24 hours — price targets & rec trend
  dividends: 7 * 24 * 60 * 60 * 1000, // 7 days — per-share payout history
} as const;

/** How far back dividend history is fetched (5 years). */
const DIVIDEND_LOOKBACK_DAYS = 5 * 365;
const SERIES_EDGE_TOLERANCE_DAYS = 7;
/** Days fetched again with the latest prices, to see whether the earlier ones still hold. */
const SERIES_OVERLAP_DAYS = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

function isStale(fetchedAt: Date, ttlMs: number): boolean {
  return Date.now() - fetchedAt.getTime() > ttlMs;
}

function n(v: { toNumber(): number } | number | null | undefined): number | null {
  if (v == null) return null;
  return typeof v === "number" ? v : v.toNumber();
}

function uniqSymbols(symbols: string[]): string[] {
  return [...new Set(symbols.map((symbol) => symbol.trim()).filter(Boolean))];
}

function historicalDateTime(date: string): number {
  const time = Date.parse(`${date}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(time)) {
    throw new Error(`Invalid historical market date: ${date}`);
  }
  return time;
}

function datesWithin(left: string, right: string, days: number): boolean {
  return Math.abs(historicalDateTime(left) - historicalDateTime(right)) <= days * DAY_MS;
}

// ─── Computed technicals (from stored time series) ────────────────────────

export type Technicals = {
  sma50: number | null;
  sma200: number | null;
  rsi14: number | null;
};

function computeTechnicals(series: PricePoint[]): Technicals {
  const closes = series.map((p) => p.close);
  const len = closes.length;

  const sma = (window: number): number | null => {
    if (len < window) return null;
    const slice = closes.slice(-window);
    return slice.reduce((s, v) => s + v, 0) / window;
  };

  const rsi14 = (): number | null => {
    if (len < 15) return null;
    const recent = closes.slice(-15);
    let gains = 0,
      losses = 0;
    for (let i = 1; i < 15; i++) {
      const d = recent[i] - recent[i - 1];
      if (d > 0) gains += d;
      else losses += -d;
    }
    const avgGain = gains / 14;
    const avgLoss = losses / 14;
    if (avgLoss === 0) return 100;
    const rs = avgGain / avgLoss;
    return 100 - 100 / (1 + rs);
  };

  return { sma50: sma(50), sma200: sma(200), rsi14: rsi14() };
}

// ─── Return-by-period (computed from time series) ─────────────────────────

export type ReturnPeriod = {
  label: string;
  returnPct: number | null;
};

function computePeriods(series: PricePoint[]): ReturnPeriod[] {
  if (series.length === 0)
    return [
      { label: "1M", returnPct: null },
      { label: "3M", returnPct: null },
      { label: "6M", returnPct: null },
      { label: "YTD", returnPct: null },
      { label: "1Y", returnPct: null },
    ];

  const current = series.at(-1)!.close;
  const today = appToday();
  const ytdStart = `${today.getUTCFullYear()}-01-01`;

  const closestBefore = (daysAgo: number): number | null => {
    const target = new Date(today.getTime() - daysAgo * DAY_MS).toISOString().slice(0, 10);
    // find the last entry on or before target date
    const candidates = series.filter((p) => p.date <= target);
    return candidates.at(-1)?.close ?? null;
  };

  const retPct = (base: number | null) =>
    base != null && base !== 0 ? ((current - base) / base) * 100 : null;

  return [
    { label: "1M", returnPct: retPct(closestBefore(30)) },
    { label: "3M", returnPct: retPct(closestBefore(91)) },
    { label: "6M", returnPct: retPct(closestBefore(182)) },
    {
      label: "YTD",
      returnPct: retPct(series.filter((p) => p.date <= ytdStart).at(-1)?.close ?? null),
    },
    { label: "1Y", returnPct: retPct(closestBefore(365)) },
  ];
}

// ─── News classification (deterministic — keyword rules, no AI) ───────────

function classifyTag(title: string): NewsTag {
  const t = title.toLowerCase();
  if (/\b(dividend|distribution|payout|yield)\b/.test(t)) return "DIVIDEND";
  if (
    /\b(upgrade|downgrade|price target|analyst|rating|overweight|underweight|outperform|buy rating)\b/.test(
      t
    )
  )
    return "ANALYST";
  if (/\b(earnings|revenue|eps|profit|guidance|quarter|q[1-4]\b|results)\b/.test(t))
    return "EARNINGS";
  if (/\b(lawsuit|antitrust|regulat|sec\b|probe|investigat|fine|settlement|subpoena)\b/.test(t))
    return "REGULATORY";
  if (/\b(acqui|merger|takeover|buyout|deal|stake|spinoff)\b/.test(t)) return "M&A";
  if (/\b(launch|unveil|product|release|chip|iphone|model|feature|rollout)\b/.test(t))
    return "PRODUCT";
  if (/\b(sector|industry|market|index|s&p|nasdaq|stocks)\b/.test(t)) return "SECTOR";
  return "NEWS";
}

// Normalise ticker shapes across providers (BRK-B vs BRK.B, VFV.TO).
function normTicker(s: string): string {
  return s.toUpperCase().replace(/[.\-]/g, "");
}

function scoreRelevance(symbol: string, related: string[]): NewsRelevance | null {
  const target = normTicker(symbol);
  const idx = related.findIndex((r) => normTicker(r) === target);
  if (idx === -1) return null; // ticker absent → noise, filter out
  if (related.length === 1 || idx === 0) return "high";
  if (related.length <= 4) return "med";
  return "low";
}

const RELEVANCE_WEIGHT: Record<NewsRelevance, number> = { high: 3, med: 2, low: 1 };

/** Classify, drop noise (ticker absent), and sort by relevance then recency. */
function rankNews(symbol: string, items: NewsItem[]): RankedNewsItem[] {
  const ranked: RankedNewsItem[] = [];
  for (const item of items) {
    const relevance = scoreRelevance(symbol, item.relatedTickers);
    if (relevance == null) continue; // filtered as irrelevant
    ranked.push({ ...item, tag: classifyTag(item.title), relevance });
  }
  return byRelevance(ranked);
}

/** Most relevant first, then newest. */
function byRelevance(items: RankedNewsItem[]): RankedNewsItem[] {
  const time = (item: RankedNewsItem) => (item.publishedAt ? Date.parse(item.publishedAt) : 0);
  return items.sort(
    (a, b) => RELEVANCE_WEIGHT[b.relevance] - RELEVANCE_WEIGHT[a.relevance] || time(b) - time(a)
  );
}

// ─── Combined payload for the position page ───────────────────────────────

export type PositionMarketData = {
  quote: MarketQuote | null;
  profile: SecurityProfile | null;
  fundamentals: SecurityFundamentals | null;
  series: PricePoint[];
  news: RankedNewsItem[];
  events: MarketEvents | null;
  analyst: AnalystConsensus | null;
  dividends: DividendPayment[];
  technicals: Technicals;
  periods: ReturnPeriod[];
};

// ─── Service ──────────────────────────────────────────────────────────────

export class MarketDataService {
  constructor(private readonly provider: MarketDataProvider) {}

  /**
   * Asks the provider about symbols whose saved answer is missing or old. When it can't say, the
   * saved answer stays, and it's left alone for a while: an old price is better than none, and
   * nobody should wait at every visit for something that isn't there.
   */
  private async refresh<T>(
    kind: MarketDataCacheKind,
    symbols: string[],
    ask: (symbol: string) => Promise<T | null>,
    saved: (symbol: string) => T | null
  ): Promise<Map<string, T | null>> {
    const answers = new Map(symbols.map((symbol) => [symbol, saved(symbol)]));
    const waiting = await askedRecently(kind, symbols);
    const unanswered: string[] = [];
    await Promise.all(
      symbols
        .filter((symbol) => !waiting.has(symbol))
        .map(async (symbol) => {
          recordMarketDataCache(kind, "providerFetch");
          const fresh = await ask(symbol).catch(() => null);
          if (fresh) answers.set(symbol, fresh);
          else unanswered.push(symbol);
        })
    );
    await noteAsked(kind, unanswered);
    return answers;
  }

  // ── Quote ────────────────────────────────────────────────────────────

  async getQuote(symbol: string, maxAgeMs: number = TTL.quote): Promise<MarketQuote | null> {
    return (await this.getQuotes([symbol], maxAgeMs))[0] ?? null;
  }

  /** Batched getQuote — preserves input order; null for symbols that fail. */
  async getQuotes(
    symbols: string[],
    maxAgeMs: number = TTL.quote
  ): Promise<(MarketQuote | null)[]> {
    const unique = uniqSymbols(symbols);
    if (unique.length === 0) return symbols.map(() => null);

    const cachedRows = await prisma.marketQuote.findMany({
      where: { symbol: { in: unique } },
    });
    const cachedBySymbol = new Map(cachedRows.map((row) => [row.symbol, row]));
    const bySymbol = new Map<string, MarketQuote | null>();
    const refresh: string[] = [];

    for (const symbol of unique) {
      const cached = cachedBySymbol.get(symbol);
      if (cached && !isStale(cached.updatedAt, maxAgeMs)) {
        recordMarketDataCache("quote", "hit");
        bySymbol.set(symbol, this.quoteFromRow(symbol, cached));
      } else {
        recordMarketDataCache("quote", cached ? "stale" : "miss");
        refresh.push(symbol);
      }
    }

    const waiting = await askedRecently("quote", refresh, ASK_AGAIN_FOR_PRICES_MS);
    const ask = refresh.filter((symbol) => !waiting.has(symbol));
    let fresh: MarketQuote[] = [];
    if (ask.length > 0) {
      recordMarketDataCache("quote", "providerFetch");
      fresh = await this.provider.getQuotes(ask).catch(() => []);
      await this.saveQuotes(fresh).catch((error: unknown) =>
        logger.warn({ error: safeError(error) }, "prices couldn't be saved")
      );
    }
    const freshBySymbol = new Map(fresh.map((quote) => [quote.symbol, quote]));
    await noteAsked(
      "quote",
      ask.filter((symbol) => !freshBySymbol.has(symbol))
    );
    for (const symbol of refresh) {
      const cached = cachedBySymbol.get(symbol);
      bySymbol.set(
        symbol,
        freshBySymbol.get(symbol) ?? (cached ? this.quoteFromRow(symbol, cached) : null)
      );
    }

    return symbols.map((symbol) => bySymbol.get(symbol.trim()) ?? null);
  }

  private quoteFromRow(
    symbol: string,
    cached: NonNullable<Awaited<ReturnType<typeof prisma.marketQuote.findUnique>>>
  ): MarketQuote | null {
    // Nothing trades at zero. An unknown symbol used to be saved like that.
    const price = n(cached.price);
    if (!price) return null;
    return {
      symbol,
      currency: cached.currency ?? "USD",
      price,
      change: n(cached.change) ?? 0,
      changePct: n(cached.changePct) ?? 0,
      open: n(cached.open),
      prevClose: n(cached.prevClose),
      dayHigh: n(cached.dayHigh),
      dayLow: n(cached.dayLow),
      high52w: n(cached.high52w),
      low52w: n(cached.low52w),
      volume: cached.volume != null ? Number(cached.volume) : null,
      avgVolume: cached.avgVolume != null ? Number(cached.avgVolume) : null,
      marketCap: n(cached.marketCap),
      fetchedAt: cached.fetchedAt.toISOString(),
    };
  }

  private async saveQuotes(quotes: MarketQuote[]) {
    if (quotes.length === 0) return;
    const whole = (value: number | null) => (value == null ? null : BigInt(Math.round(value)));
    const now = new Date();
    const rows = [...quotes]
      // Two visits at once save the same prices, so always in the same order.
      .sort((a, b) => a.symbol.localeCompare(b.symbol))
      .map(
        (q) =>
          Prisma.sql`(${q.symbol}, ${q.currency}, ${q.price}, ${q.change}, ${q.changePct}, ${q.open},
            ${q.prevClose}, ${q.dayHigh}, ${q.dayLow}, ${q.high52w}, ${q.low52w}, ${whole(q.volume)},
            ${whole(q.avgVolume)}, ${q.marketCap}, ${new Date(q.fetchedAt)}, ${now})`
      );
    await prisma.$executeRaw`
      INSERT INTO "MarketQuote" ("symbol", "currency", "price", "change", "changePct", "open",
        "prevClose", "dayHigh", "dayLow", "high52w", "low52w", "volume",
        "avgVolume", "marketCap", "fetchedAt", "updatedAt")
      VALUES ${Prisma.join(rows)}
      ON CONFLICT ("symbol") DO UPDATE SET
        "currency" = EXCLUDED."currency",
        "price" = EXCLUDED."price",
        "change" = EXCLUDED."change",
        "changePct" = EXCLUDED."changePct",
        "open" = EXCLUDED."open",
        "prevClose" = EXCLUDED."prevClose",
        "dayHigh" = EXCLUDED."dayHigh",
        "dayLow" = EXCLUDED."dayLow",
        "high52w" = EXCLUDED."high52w",
        "low52w" = EXCLUDED."low52w",
        "volume" = EXCLUDED."volume",
        "avgVolume" = EXCLUDED."avgVolume",
        "marketCap" = EXCLUDED."marketCap",
        "fetchedAt" = EXCLUDED."fetchedAt",
        "updatedAt" = EXCLUDED."updatedAt"`;
  }

  // ── Profile + Fundamentals (stored together in MarketProfile) ────────

  async getProfile(symbol: string): Promise<SecurityProfile | null> {
    return (await this.getProfiles([symbol]))[0] ?? null;
  }

  async getProfiles(symbols: string[]): Promise<(SecurityProfile | null)[]> {
    const unique = uniqSymbols(symbols);
    if (unique.length === 0) return symbols.map(() => null);

    const cachedRows = await prisma.marketProfile.findMany({
      where: { symbol: { in: unique } },
    });
    const cachedBySymbol = new Map(cachedRows.map((row) => [row.symbol, row]));
    const bySymbol = new Map<string, SecurityProfile | null>();
    const refresh: string[] = [];

    for (const symbol of unique) {
      const cached = cachedBySymbol.get(symbol);
      if (cached?.profileFetchedAt && !isStale(cached.profileFetchedAt, TTL.profile)) {
        recordMarketDataCache("profile", "hit");
        bySymbol.set(symbol, this.profileFromRow(symbol, cached));
      } else {
        recordMarketDataCache("profile", cached ? "stale" : "miss");
        refresh.push(symbol);
      }
    }

    const answers = await this.refresh<SecurityProfile>(
      "profile",
      refresh,
      async (symbol) => {
        const fresh = await this.provider.getProfile(symbol);
        if (fresh) await this.upsertProfile(symbol, { profile: fresh });
        return fresh;
      },
      (symbol) => {
        const cached = cachedBySymbol.get(symbol);
        return cached?.profileFetchedAt ? this.profileFromRow(symbol, cached) : null;
      }
    );
    for (const [symbol, answer] of answers) bySymbol.set(symbol, answer);

    return symbols.map((symbol) => bySymbol.get(symbol.trim()) ?? null);
  }

  /** What a symbol is called. Looked up once, and then kept. */
  async getName(symbol: string): Promise<string | null> {
    const cached = await prisma.marketProfile.findUnique({
      where: { symbol },
      select: { name: true },
    });
    if (cached?.name || (await askedRecently("name", [symbol])).has(symbol)) {
      return cached?.name ?? null;
    }
    const letters = (value: string) => value.toUpperCase().replace(/[.\-]/g, "");
    const results = await this.provider.searchSymbols(symbol, 3).catch(() => []);
    const name = results.find((r) => letters(r.symbol) === letters(symbol))?.name ?? null;
    if (name) {
      await prisma.marketProfile.upsert({
        where: { symbol },
        create: { symbol, name, fetchedAt: new Date() },
        update: { name },
      });
    } else {
      await noteAsked("name", [symbol]);
    }
    return name;
  }

  async getFundamentals(symbol: string): Promise<SecurityFundamentals | null> {
    return (await this.getFundamentalsForSymbols([symbol]))[0] ?? null;
  }

  async getFundamentalsForSymbols(symbols: string[]): Promise<(SecurityFundamentals | null)[]> {
    const unique = uniqSymbols(symbols);
    if (unique.length === 0) return symbols.map(() => null);

    const cachedRows = await prisma.marketProfile.findMany({
      where: { symbol: { in: unique } },
    });
    const cachedBySymbol = new Map(cachedRows.map((row) => [row.symbol, row]));
    const bySymbol = new Map<string, SecurityFundamentals | null>();
    const refresh: string[] = [];

    for (const symbol of unique) {
      const cached = cachedBySymbol.get(symbol);
      if (cached?.fundamentalsFetchedAt && !isStale(cached.fundamentalsFetchedAt, TTL.profile)) {
        recordMarketDataCache("fundamentals", "hit");
        bySymbol.set(symbol, this.fundamentalsFromRow(symbol, cached));
      } else {
        recordMarketDataCache("fundamentals", cached ? "stale" : "miss");
        refresh.push(symbol);
      }
    }

    const answers = await this.refresh<SecurityFundamentals>(
      "fundamentals",
      refresh,
      async (symbol) => {
        const fresh = await this.provider.getFundamentals(symbol);
        if (fresh) await this.upsertProfile(symbol, { fundamentals: fresh });
        return fresh;
      },
      (symbol) => {
        const cached = cachedBySymbol.get(symbol);
        return cached?.fundamentalsFetchedAt ? this.fundamentalsFromRow(symbol, cached) : null;
      }
    );
    for (const [symbol, answer] of answers) bySymbol.set(symbol, answer);

    return symbols.map((symbol) => bySymbol.get(symbol.trim()) ?? null);
  }

  private profileFromRow(
    symbol: string,
    cached: NonNullable<Awaited<ReturnType<typeof prisma.marketProfile.findUnique>>>
  ): SecurityProfile {
    return {
      symbol,
      name: cached.name,
      sector: cached.sector,
      industry: cached.industry,
      country: cached.country,
      description: cached.description,
      fetchedAt: cached.profileFetchedAt!.toISOString(),
    };
  }

  private fundamentalsFromRow(
    symbol: string,
    cached: NonNullable<Awaited<ReturnType<typeof prisma.marketProfile.findUnique>>>
  ): SecurityFundamentals {
    return {
      symbol,
      isFund: cached.isFund,
      peRatio: n(cached.peRatio),
      forwardPe: n(cached.forwardPe),
      pbRatio: n(cached.pbRatio),
      evEbitda: n(cached.evEbitda),
      revenueGrowthPct: n(cached.revenueGrowthPct),
      epsGrowthPct: n(cached.epsGrowthPct),
      grossMarginPct: n(cached.grossMarginPct),
      operatingMarginPct: n(cached.operatingMarginPct),
      freeCashFlow: n(cached.freeCashFlow),
      dividendYieldPct: n(cached.dividendYieldPct),
      expenseRatioPct: n(cached.expenseRatioPct),
      aum: n(cached.aum),
      holdingsCount: cached.holdingsCount,
      beta: n(cached.beta),
      fetchedAt: cached.fundamentalsFetchedAt!.toISOString(),
    };
  }

  private async upsertProfile(
    symbol: string,
    data: { profile?: SecurityProfile | null; fundamentals?: SecurityFundamentals | null }
  ) {
    const p = data.profile;
    const f = data.fundamentals;
    const now = new Date();
    await prisma.marketProfile.upsert({
      where: { symbol },
      create: {
        symbol,
        name: p?.name ?? null,
        sector: p?.sector ?? null,
        industry: p?.industry ?? null,
        country: p?.country ?? null,
        description: p?.description ?? null,
        isFund: f?.isFund ?? false,
        peRatio: f?.peRatio,
        forwardPe: f?.forwardPe,
        pbRatio: f?.pbRatio,
        evEbitda: f?.evEbitda,
        revenueGrowthPct: f?.revenueGrowthPct,
        epsGrowthPct: f?.epsGrowthPct,
        grossMarginPct: f?.grossMarginPct,
        operatingMarginPct: f?.operatingMarginPct,
        freeCashFlow: f?.freeCashFlow,
        dividendYieldPct: f?.dividendYieldPct,
        expenseRatioPct: f?.expenseRatioPct,
        aum: f?.aum,
        holdingsCount: f?.holdingsCount,
        beta: f?.beta,
        fetchedAt: now,
        profileFetchedAt: p ? now : null,
        fundamentalsFetchedAt: f ? now : null,
      },
      update: {
        ...(p != null && {
          // The provider's profile has no name, so keep one found by getName().
          ...(p.name && { name: p.name }),
          sector: p.sector,
          industry: p.industry,
          country: p.country,
          description: p.description,
          profileFetchedAt: now,
        }),
        ...(f != null && {
          isFund: f.isFund,
          peRatio: f.peRatio,
          forwardPe: f.forwardPe,
          pbRatio: f.pbRatio,
          evEbitda: f.evEbitda,
          revenueGrowthPct: f.revenueGrowthPct,
          epsGrowthPct: f.epsGrowthPct,
          grossMarginPct: f.grossMarginPct,
          operatingMarginPct: f.operatingMarginPct,
          freeCashFlow: f.freeCashFlow,
          dividendYieldPct: f.dividendYieldPct,
          expenseRatioPct: f.expenseRatioPct,
          aum: f.aum,
          holdingsCount: f.holdingsCount,
          beta: f.beta,
          fundamentalsFetchedAt: now,
        }),
        fetchedAt: now,
      },
    });
  }

  // ── Time series ───────────────────────────────────────────────────────

  async getTimeSeries(symbol: string, days = 400): Promise<PricePoint[]> {
    const startDate = new Date(Date.now() - days * DAY_MS).toISOString().slice(0, 10);
    const endDate = new Date().toISOString().slice(0, 10);
    return this.getTimeSeriesRange(symbol, { startDate, endDate });
  }

  async getTimeSeriesRange(symbol: string, range: HistoricalDateRange): Promise<PricePoint[]> {
    historicalDateTime(range.startDate);
    historicalDateTime(range.endDate);
    if (range.endDate < range.startDate) {
      throw new Error("Historical market end date must not precede start date");
    }

    const loadRows = () =>
      prisma.marketPriceDay.findMany({
        where: {
          symbol,
          date: { gte: range.startDate, lte: range.endDate },
        },
        orderBy: { date: "asc" },
      });
    let rows = await loadRows();

    const covers = (points: { date: string }[]) => {
      const [first, last] = [points[0], points.at(-1)];
      return (
        first != null &&
        last != null &&
        datesWithin(first.date, range.startDate, SERIES_EDGE_TOLERANCE_DAYS) &&
        datesWithin(last.date, range.endDate, SERIES_EDGE_TOLERANCE_DAYS)
      );
    };
    const newest = rows.at(-1);
    const isOld = !newest || isStale(newest.fetchedAt, TTL.series);
    // Something listed last month has no older prices, and something no longer traded no newer
    // ones. That's remembered per first month asked for: a longer period may still have more.
    const kind = `series:${range.startDate.slice(0, 7)}`;
    const complete = covers(rows);
    if ((!complete || isOld) && !(await askedRecently(kind, [symbol])).has(symbol)) {
      recordMarketDataCache("series", rows.length > 0 ? "stale" : "miss");
      recordMarketDataCache("series", "providerFetch");
      const fresh =
        (complete ? await this.latestPrices(symbol, range, rows) : null) ??
        (await this.provider.getTimeSeriesRange(symbol, range).catch(() => []));
      if (fresh.length > 0) {
        await this.saveTimeSeries(symbol, fresh);
        rows = await loadRows();
      }
      if (fresh.length === 0 || !covers(rows)) await noteAsked(kind, [symbol]);
    } else {
      recordMarketDataCache("series", "hit");
    }

    return rows.map((r) => ({
      date: r.date,
      close: n(r.close)!,
      open: n(r.open),
      high: n(r.high),
      low: n(r.low),
      volume: r.volume != null ? Number(r.volume) : null,
    }));
  }

  /**
   * The newest prices, when the ones already saved still hold. Null after a split, for example,
   * because the provider then restates every earlier price and all of them have to be fetched.
   */
  private async latestPrices(
    symbol: string,
    range: HistoricalDateRange,
    saved: { date: string; close: Prisma.Decimal }[]
  ): Promise<PricePoint[] | null> {
    const newest = saved.at(-1)!;
    const startDate = new Date(historicalDateTime(newest.date) - SERIES_OVERLAP_DAYS * DAY_MS)
      .toISOString()
      .slice(0, 10);
    if (startDate <= range.startDate) return null;
    const latest = await this.provider
      .getTimeSeriesRange(symbol, { startDate, endDate: range.endDate })
      .catch(() => []);
    const closes = new Map(latest.map((point) => [point.date, point.close]));
    // The newest one may have been saved while the market was still open, so it can differ.
    const same = saved
      .filter((row) => row.date < newest.date && closes.has(row.date))
      .map((row) => Math.abs(closes.get(row.date)! / n(row.close)! - 1) < 0.001);
    return same.length > 0 && same.every(Boolean) ? latest : null;
  }

  private async saveTimeSeries(symbol: string, points: PricePoint[]) {
    if (points.length === 0) return;
    const fetchedAt = new Date();
    // Bulk upsert: one INSERT ... ON CONFLICT per chunk instead of N statements
    // inside an interactive transaction (which blew the 5s timeout). New rows get
    // a generated id; ON CONFLICT DO UPDATE never rewrites existing ids.
    for (let offset = 0; offset < points.length; offset += 500) {
      const batch = points.slice(offset, offset + 500);
      const rows = batch.map(
        (p) =>
          Prisma.sql`(gen_random_uuid()::text, ${symbol}, ${p.date}, ${p.close}, ${p.open}, ${p.high}, ${p.low}, ${
            p.volume != null ? BigInt(Math.round(p.volume)) : null
          }, ${fetchedAt})`
      );
      await prisma.$executeRaw`
        INSERT INTO "MarketPriceDay" ("id", "symbol", "date", "close", "open", "high", "low", "volume", "fetchedAt")
        VALUES ${Prisma.join(rows)}
        ON CONFLICT ("symbol", "date") DO UPDATE SET
          "close" = EXCLUDED."close",
          "open" = EXCLUDED."open",
          "high" = EXCLUDED."high",
          "low" = EXCLUDED."low",
          "volume" = EXCLUDED."volume",
          "fetchedAt" = EXCLUDED."fetchedAt"
      `;
    }
  }

  // ── News (classified + relevance-ranked) ─────────────────────────────

  async getNews(symbol: string, count = 6): Promise<RankedNewsItem[]> {
    const cached = await prisma.marketNews.findMany({
      where: { symbol },
      orderBy: { publishedAt: "desc" },
    });
    // Saved rows are already filtered and classified.
    const saved = byRelevance(
      cached.map((c) => ({
        title: c.title,
        source: c.source,
        url: c.url,
        publishedAt: c.publishedAt?.toISOString() ?? null,
        summary: c.summary,
        relatedTickers: [],
        tag: (c.tag as RankedNewsItem["tag"]) ?? "NEWS",
        relevance: (c.relevance as RankedNewsItem["relevance"]) ?? "low",
      }))
    ).slice(0, count);
    const newest = cached[0];
    if (newest && !isStale(newest.fetchedAt, TTL.news)) {
      recordMarketDataCache("news", "hit");
      return saved;
    }
    recordMarketDataCache("news", newest ? "stale" : "miss");
    const answers = await this.refresh<RankedNewsItem[]>(
      "news",
      [symbol],
      async () => {
        // Fetch extra so relevance filtering still leaves a full set.
        const fresh = rankNews(symbol, await this.provider.getNews(symbol, count * 3));
        const best = fresh.slice(0, count);
        if (best.length === 0) return null;
        await this.saveNews(symbol, best);
        return best;
      },
      () => saved
    );
    return answers.get(symbol) ?? [];
  }

  private async saveNews(symbol: string, items: RankedNewsItem[]) {
    // Replace all news for this symbol with the fresh, ranked batch.
    await prisma.$transaction([
      prisma.marketNews.deleteMany({ where: { symbol } }),
      prisma.marketNews.createMany({
        data: items.map((n) => ({
          symbol,
          title: n.title,
          source: n.source,
          url: n.url,
          summary: n.summary,
          tag: n.tag,
          relevance: n.relevance,
          publishedAt: n.publishedAt ? new Date(n.publishedAt) : null,
        })),
        skipDuplicates: true,
      }),
    ]);
  }

  // ── Events (earnings / dividend calendar) ────────────────────────────

  async getEvents(symbol: string): Promise<MarketEvents | null> {
    return (await this.getEventsForSymbols([symbol]))[0] ?? null;
  }

  async getEventsForSymbols(symbols: string[]): Promise<(MarketEvents | null)[]> {
    const unique = uniqSymbols(symbols);
    if (unique.length === 0) return symbols.map(() => null);

    const cachedRows = await prisma.marketEvents.findMany({
      where: { symbol: { in: unique } },
    });
    const cachedBySymbol = new Map(cachedRows.map((row) => [row.symbol, row]));
    const bySymbol = new Map<string, MarketEvents | null>();
    const refresh: string[] = [];

    for (const symbol of unique) {
      const cached = cachedBySymbol.get(symbol);
      if (cached && !isStale(cached.updatedAt, TTL.events)) {
        recordMarketDataCache("events", "hit");
        bySymbol.set(symbol, this.eventsFromRow(symbol, cached));
      } else {
        recordMarketDataCache("events", cached ? "stale" : "miss");
        refresh.push(symbol);
      }
    }

    const answers = await this.refresh<MarketEvents>(
      "events",
      refresh,
      // Null means there are none, which is an answer too: old dates must go.
      async (symbol) => {
        const none = { nextEarnings: null, exDividend: null, dividendDate: null };
        const fetchedAt = new Date().toISOString();
        const fresh = (await this.provider.getEvents(symbol)) ?? { symbol, ...none, fetchedAt };
        await this.saveEvents(fresh);
        return fresh;
      },
      (symbol) => {
        const cached = cachedBySymbol.get(symbol);
        return cached ? this.eventsFromRow(symbol, cached) : null;
      }
    );
    for (const [symbol, answer] of answers) bySymbol.set(symbol, answer);

    return symbols.map((symbol) => bySymbol.get(symbol.trim()) ?? null);
  }

  private eventsFromRow(
    symbol: string,
    cached: NonNullable<Awaited<ReturnType<typeof prisma.marketEvents.findUnique>>>
  ): MarketEvents {
    return {
      symbol,
      nextEarnings: cached.nextEarnings?.toISOString() ?? null,
      exDividend: cached.exDividend?.toISOString() ?? null,
      dividendDate: cached.dividendDate?.toISOString() ?? null,
      fetchedAt: cached.fetchedAt.toISOString(),
    };
  }

  private async saveEvents(fresh: MarketEvents) {
    await prisma.marketEvents.upsert({
      where: { symbol: fresh.symbol },
      create: {
        symbol: fresh.symbol,
        nextEarnings: fresh.nextEarnings ? new Date(fresh.nextEarnings) : null,
        exDividend: fresh.exDividend ? new Date(fresh.exDividend) : null,
        dividendDate: fresh.dividendDate ? new Date(fresh.dividendDate) : null,
        fetchedAt: new Date(fresh.fetchedAt),
      },
      update: {
        nextEarnings: fresh.nextEarnings ? new Date(fresh.nextEarnings) : null,
        exDividend: fresh.exDividend ? new Date(fresh.exDividend) : null,
        dividendDate: fresh.dividendDate ? new Date(fresh.dividendDate) : null,
        fetchedAt: new Date(fresh.fetchedAt),
      },
    });
  }

  // ── Analyst consensus ─────────────────────────────────────────────────

  async getAnalyst(symbol: string): Promise<AnalystConsensus | null> {
    const cached = await prisma.marketAnalyst.findUnique({ where: { symbol } });
    const saved = cached && {
      symbol,
      targetLow: n(cached.targetLow),
      targetMean: n(cached.targetMean),
      targetHigh: n(cached.targetHigh),
      analystCount: cached.analystCount,
      recKey: cached.recKey,
      recMean: n(cached.recMean),
      strongBuy: cached.strongBuy,
      buy: cached.buy,
      hold: cached.hold,
      sell: cached.sell,
      strongSell: cached.strongSell,
      fetchedAt: cached.fetchedAt.toISOString(),
    };
    if (cached && !isStale(cached.updatedAt, TTL.analyst)) {
      recordMarketDataCache("analyst", "hit");
      return saved;
    }
    recordMarketDataCache("analyst", cached ? "stale" : "miss");
    const answers = await this.refresh<AnalystConsensus>(
      "analyst",
      [symbol],
      async () => {
        const fresh = await this.provider.getAnalyst(symbol);
        if (!fresh) return null;
        const data = { ...fresh, fetchedAt: new Date(fresh.fetchedAt) };
        await prisma.marketAnalyst.upsert({ where: { symbol }, create: data, update: data });
        return fresh;
      },
      () => saved
    );
    return answers.get(symbol) ?? null;
  }

  // ── Dividend history ──────────────────────────────────────────────────

  async getDividends(symbol: string): Promise<DividendPayment[]> {
    const cached = await prisma.marketDividend.findMany({
      where: { symbol },
      orderBy: { date: "asc" },
    });
    const saved = cached.map((d) => ({ date: d.date, amount: n(d.amount)! }));
    const newest = cached.at(-1);
    if (newest && !isStale(newest.fetchedAt, TTL.dividends)) {
      recordMarketDataCache("dividends", "hit");
      return saved;
    }
    recordMarketDataCache("dividends", newest ? "stale" : "miss");
    const answers = await this.refresh<DividendPayment[]>(
      "dividends",
      [symbol],
      async () => {
        const fresh = await this.provider.getDividends(symbol, DIVIDEND_LOOKBACK_DAYS);
        if (fresh.length === 0) return null;
        await prisma.$transaction([
          prisma.marketDividend.deleteMany({ where: { symbol } }),
          prisma.marketDividend.createMany({
            data: fresh.map((d) => ({ symbol, date: d.date, amount: d.amount })),
            skipDuplicates: true,
          }),
        ]);
        return fresh;
      },
      () => saved
    );
    return answers.get(symbol) ?? [];
  }

  // ── Symbol search (typeahead — no cache, user-initiated) ──────────────

  async searchSymbols(query: string, count = 8): Promise<SymbolSearchResult[]> {
    return this.provider.searchSymbols(query, count);
  }

  // ── Combined fetch for the position page ─────────────────────────────

  async getPositionMarketData(symbol: string): Promise<PositionMarketData> {
    const [quote, profile, fundamentals, series, news, events, analyst, dividends] =
      await Promise.all([
        this.getQuote(symbol).catch(() => null),
        this.getProfile(symbol).catch(() => null),
        this.getFundamentals(symbol).catch(() => null),
        this.getTimeSeries(symbol, 400).catch(() => [] as PricePoint[]),
        this.getNews(symbol, 6).catch(() => [] as RankedNewsItem[]),
        this.getEvents(symbol).catch(() => null),
        this.getAnalyst(symbol).catch(() => null),
        this.getDividends(symbol).catch(() => [] as DividendPayment[]),
      ]);
    return {
      quote,
      profile,
      fundamentals,
      series,
      news,
      events,
      analyst,
      dividends,
      technicals: computeTechnicals(series),
      periods: computePeriods(series),
    };
  }
}
