import { formatRelativeTime } from "@/lib/format";
import type { PositionDetail } from "@/lib/investments/types";

import { AiInsightsDeferred } from "../position-deferred";

function FreshRow({
  lbl,
  v,
  live,
  stale,
}: {
  lbl: string;
  v: string;
  live?: boolean;
  stale?: boolean;
}) {
  return (
    <div className="pos-fresh-row">
      <span className={"dot " + (live ? "live" : stale ? "stale" : "")} />
      <span className="lbl">{lbl}</span>
      <span className="v">{v}</span>
    </div>
  );
}

export function Rail({ p }: { p: PositionDetail }) {
  const isUsd = p.currency.toUpperCase() === "USD";
  const { quote, fundamentals, news = [] } = p.marketData ?? {};
  const newest = news
    .map((story) => story.publishedAt)
    .filter((date) => date != null)
    .sort()
    .at(-1);
  return (
    <aside className="pos-rail">
      <AiInsightsDeferred symbol={p.symbol} />
      <div className="rail-card">
        <div className="rail-head">
          <div className="rail-title">Data freshness</div>
        </div>
        <div className="pos-fresh">
          <FreshRow
            lbl="Positions"
            v={p.lastSync ? formatRelativeTime(p.lastSync) : "—"}
            live={p.syncIsFresh}
          />
          <FreshRow
            lbl="Price"
            v={quote ? `Delayed · ${formatRelativeTime(quote.fetchedAt)}` : "At last sync"}
            live={Boolean(quote)}
            stale={!quote}
          />
          <FreshRow
            lbl="Fundamentals"
            v={fundamentals ? formatRelativeTime(fundamentals.fetchedAt) : "None for this one"}
            live={Boolean(fundamentals)}
          />
          <FreshRow
            lbl="Latest news"
            v={newest ? formatRelativeTime(newest) : "No headlines"}
            live={Boolean(newest)}
          />
          <FreshRow lbl="FX (USD/CAD)" v={isUsd ? "From sync" : "n/a"} />
        </div>
        <div className="pos-fresh-foot">
          <span>Sources · SnapTrade, Yahoo Finance</span>
        </div>
      </div>
    </aside>
  );
}
