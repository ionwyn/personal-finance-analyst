import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";

const MINUTE_MS = 60 * 1000;

/** How long to wait before asking again for something a provider didn't have. */
export const ASK_AGAIN_MS = 60 * MINUTE_MS;
/** Prices are what people come for, so those are tried again sooner. */
export const ASK_AGAIN_FOR_PRICES_MS = 5 * MINUTE_MS;

/**
 * Remembers what providers had no answer for. A fund has no analysts and a new listing has no
 * old prices, so without this they'd be asked at every visit, and the page would wait each time.
 */
export async function askedRecently(
  kind: string,
  symbols: string[],
  withinMs: number = ASK_AGAIN_MS
): Promise<Set<string>> {
  if (symbols.length === 0) return new Set();
  const rows = await prisma.marketIntelFetch.findMany({
    where: { kind, symbol: { in: symbols }, fetchedAt: { gt: new Date(Date.now() - withinMs) } },
    select: { symbol: true },
  });
  return new Set(rows.map((row) => row.symbol));
}

export async function noteAsked(kind: string, symbols: string[]): Promise<void> {
  if (symbols.length === 0) return;
  const askedAt = new Date();
  // Two visits at once write the same rows, so always in the same order.
  const rows = [...symbols].sort().map((symbol) => Prisma.sql`(${symbol}, ${kind}, ${askedAt})`);
  await prisma.$executeRaw`
    INSERT INTO "MarketIntelFetch" ("symbol", "kind", "fetchedAt") VALUES ${Prisma.join(rows)}
    ON CONFLICT ("symbol", "kind") DO UPDATE SET "fetchedAt" = EXCLUDED."fetchedAt"`;
}
