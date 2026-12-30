// Client-safe search types and helpers (no Prisma) — imported by the command
// palette as well as the server-side search.

export const MIN_QUERY_LENGTH = 2;

// Searches span all history, so links into /app/transactions must widen its
// default 30-day window or the matched rows would be filtered out.
const ALL_HISTORY_FROM = "2000-01-01";

export type TransactionHit = {
  id: string;
  name: string;
  account: string;
  date: string;
  amount: number;
  pending: boolean;
  href: string;
};

export type MerchantHit = {
  name: string;
  count: number;
  /** Net amount in the Plaid sign convention (positive = money out). */
  net: number;
  lastDate: string | null;
  href: string;
};

export type GlobalSearchResult = {
  query: string;
  transactions: TransactionHit[];
  transactionTotal: number;
  merchants: MerchantHit[];
};

/**
 * Parse an amount-looking query ("184.20", "$1,200", "-45") into a positive
 * magnitude. Returns null for anything that isn't purely a number so text
 * queries like "7-eleven" aren't treated as amounts.
 */
export function parseAmountQuery(q: string): number | null {
  const cleaned = q
    .trim()
    .replace(/^[-+−]/, "")
    .replace(/^\$/, "")
    .replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function isoDay(d: Date) {
  return d.toISOString().split("T")[0];
}

export function transactionHref(t: { name: string; date: Date }) {
  const day = isoDay(t.date);
  const params = new URLSearchParams({ q: t.name, from: day, to: day });
  return `/app/transactions?${params.toString()}`;
}

export function merchantHref(name: string) {
  // Without a last day, the page goes up to today where the person is.
  const params = new URLSearchParams({ q: name, from: ALL_HISTORY_FROM });
  return `/app/transactions?${params.toString()}`;
}

export function searchResultsHref(q: string) {
  return `/app/search?${new URLSearchParams({ q }).toString()}`;
}
