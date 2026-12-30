import type { InvestmentConnection } from "@/lib/investments/types";

export type SortKey = "symbol" | "units" | "avgCost" | "price" | "mvCAD" | "plCAD" | "plPct";
export type SortDir = "asc" | "desc";

const SORT_NAMES: Record<SortKey, string> = {
  symbol: "symbol",
  units: "units",
  avgCost: "average cost",
  price: "price",
  mvCAD: "market value",
  plCAD: "P&L $",
  plPct: "P&L %",
};

/** "Sorted by market value, highest first" */
export function sortedByLabel(key: SortKey, dir: SortDir): string {
  const order =
    key === "symbol"
      ? dir === "asc"
        ? "A to Z"
        : "Z to A"
      : dir === "asc"
        ? "lowest first"
        : "highest first";
  return `Sorted by ${SORT_NAMES[key]}, ${order}`;
}
export type ViewMode = "unified" | "by-account";

export type ConnectionPill = { cls: string; label: string };

export function connectionPill(connection: InvestmentConnection): ConnectionPill {
  switch (connection.status) {
    case "SYNCING":
      return { cls: "syncing", label: "SYNCING" };
    case "ERROR":
      return { cls: "error", label: "RE-AUTH" };
    case "DISABLED":
      return { cls: "error", label: "DISABLED" };
    default:
      return connection.isStale
        ? { cls: "warn", label: "STALE" }
        : { cls: "success", label: "HEALTHY" };
  }
}
