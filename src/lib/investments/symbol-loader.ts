import { getMarketDataService, type PositionMarketData } from "@/lib/market-data";
import { prisma } from "@/lib/prisma";

import { loadSymbolIntel, type SymbolIntelBundle } from "./intel-loader";

// ─── Market-only symbol view (not held in any account) ─────────────────────
// Backs /app/portfolio/[symbol] when getPositionDetail finds no lots, so
// any watchlist or searched ticker gets a research page.

/** An address can hold anything. Only what could be a ticker is looked up. */
const TICKER = /^[A-Z0-9^][A-Z0-9.^=-]{0,19}$/;

export type SymbolDetail = {
  symbol: string;
  name: string | null;
  currency: string;
  isFund: boolean;
  onWatchlist: boolean;
  marketData: PositionMarketData;
  intel: SymbolIntelBundle | null;
};

export async function getSymbolDetail(
  tenantId: string | null | undefined,
  rawSymbol: string
): Promise<SymbolDetail | null> {
  const symbol = decodeURIComponent(rawSymbol).trim().toUpperCase();
  if (!TICKER.test(symbol)) return null;

  const svc = getMarketDataService();
  const [marketData, watch] = await Promise.all([
    svc.getPositionMarketData(symbol).catch(() => null),
    tenantId
      ? prisma.watchlistItem.findUnique({
          where: { tenantId_symbol: { tenantId, symbol } },
        })
      : Promise.resolve(null),
  ]);

  // No quote at all → unknown ticker → let the page 404.
  if (!marketData?.quote) return null;

  const name = watch?.name ?? (await svc.getName(symbol));

  // Heuristic: funds report AUM / expense ratio but no sector profile.
  const f = marketData.fundamentals;
  const isFund = Boolean(f && f.aum != null && marketData.profile?.sector == null);

  return {
    symbol,
    name,
    currency: marketData.quote.currency,
    isFund,
    onWatchlist: watch != null,
    marketData,
    intel: await loadSymbolIntel(symbol, { isFund }).catch(() => null),
  };
}
