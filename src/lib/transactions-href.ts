import type { Route } from "next";

type Filters = {
  q?: string;
  /** Days as YYYY-MM-DD. The page shows the last 30 days without them. */
  from?: string;
  to?: string;
  /** As it's stored: a code of Plaid's or the name of someone's own. */
  category?: string;
  bucket?: "spending" | "income";
};

/** The Transactions page, already filtered. */
export function transactionsHref(filters: Filters) {
  return `/app/transactions?${new URLSearchParams(filters)}` as Route;
}
