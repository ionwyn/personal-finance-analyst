import { ledgerSymbol } from "@/lib/investments/ledger-symbol";

/** The part of a ticker that means the same company everywhere: BRK-B here is BRK.B there. */
export const habitSymbol = (ticker: string) => ledgerSymbol(ticker).replaceAll("-", ".");

/** The pages under /app/portfolio that aren't about one security. */
const PORTFOLIO_PAGES = ["activity", "contribution", "holdings", "performance"];

export type PageHabit = { kind: "portfolio" } | { kind: "research"; symbol: string } | null;

/** What opening a page says about someone's habits. For most pages, nothing. */
export function habitFor(pathname: string): PageHabit {
  const [app, section, page, ...rest] = pathname.split("/").filter(Boolean);
  if (app !== "app" || section !== "portfolio" || rest.length > 0) return null;
  if (!page || PORTFOLIO_PAGES.includes(page)) return { kind: "portfolio" };
  try {
    return { kind: "research", symbol: habitSymbol(decodeURIComponent(page)) };
  } catch {
    return null;
  }
}
