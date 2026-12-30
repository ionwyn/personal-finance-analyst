"use client";

import dynamic from "next/dynamic";

import { OnScroll } from "@/components/shared/on-scroll";
import { SkeletonChart } from "@/components/shared/skeleton";
import { formatMoney } from "@/lib/format";
import type { PositionMarketData } from "@/lib/market-data";

const DividendsChart = dynamic(() => import("./dividends-chart").then((m) => m.DividendsChart), {
  ssr: false,
  loading: () => <SkeletonChart variant="bar" />,
});

// ─── Street data: analyst consensus + dividend history ─────────────────────
// Third-party aggregates surfaced as-is. Framed as data, never as advice.

const REC_LABEL: Record<string, string> = {
  strong_buy: "STRONG BUY",
  buy: "BUY",
  hold: "HOLD",
  underperform: "UNDERPERFORM",
  sell: "SELL",
};

// ─── Analyst consensus ──────────────────────────────────────────────────────

export function AnalystPanel({ md }: { md: PositionMarketData | null }) {
  const a = md?.analyst;
  const price = md?.quote?.price ?? null;
  if (!a || (a.targetMean == null && a.analystCount == null)) return null;

  const lo = a.targetLow;
  const hi = a.targetHigh;
  const mean = a.targetMean;
  const span = lo != null && hi != null && hi > lo ? hi - lo : null;
  const posOf = (v: number) =>
    span != null && lo != null ? Math.max(0, Math.min(100, ((v - lo) / span) * 100)) : 50;

  const upside = mean != null && price != null && price > 0 ? ((mean - price) / price) * 100 : null;

  const dist = [
    { k: "strongBuy", lbl: "Strong buy", v: a.strongBuy ?? 0, color: "var(--pos)" },
    { k: "buy", lbl: "Buy", v: a.buy ?? 0, color: "var(--pos)" },
    { k: "hold", lbl: "Hold", v: a.hold ?? 0, color: "var(--text-3)" },
    { k: "sell", lbl: "Sell", v: a.sell ?? 0, color: "var(--neg)" },
    { k: "strongSell", lbl: "Strong sell", v: a.strongSell ?? 0, color: "var(--neg)" },
  ];
  const totalRecs = dist.reduce((s, d) => s + d.v, 0);

  return (
    <div className="panel pos-street">
      <div className="panel-head">
        <div className="panel-title">Street consensus</div>
        <div className="panel-meta">
          {a.analystCount != null ? `${a.analystCount} analysts · ` : ""}third-party data — not
          advice
        </div>
      </div>
      <div className="panel-body">
        <div className="pos-street-grid">
          <div className="pos-street-targets">
            <div className="pos-street-row-head">
              <span className="lbl">12-mo price targets</span>
              {a.recKey && (
                <span className="rec">
                  {REC_LABEL[a.recKey] ?? a.recKey.toUpperCase()}
                  {a.recMean != null && <em> · {a.recMean.toFixed(1)} / 5</em>}
                </span>
              )}
            </div>
            {lo != null && hi != null && span != null ? (
              <>
                <div className="pos-target-track">
                  {mean != null && (
                    <i
                      className="pin mean"
                      style={{ left: posOf(mean) + "%" }}
                      title={`Mean ${formatMoney(mean)}`}
                    />
                  )}
                  {price != null && (
                    <i
                      className="pin px"
                      style={{ left: posOf(price) + "%" }}
                      title={`Current ${formatMoney(price)}`}
                    />
                  )}
                </div>
                <div className="pos-target-scale">
                  <span>
                    Low <b>{formatMoney(lo, { digits: 0 })}</b>
                  </span>
                  <span className="mid">
                    Mean{" "}
                    <b className="mean">{mean != null ? formatMoney(mean, { digits: 0 }) : "—"}</b>
                    {upside != null && (
                      <em className={upside >= 0 ? "pos" : "neg"}>
                        {(upside >= 0 ? "+" : "−") + Math.abs(upside).toFixed(1)}% vs price
                      </em>
                    )}
                  </span>
                  <span className="hi">
                    High <b>{formatMoney(hi, { digits: 0 })}</b>
                  </span>
                </div>
              </>
            ) : (
              <div className="pos-street-none">No published targets.</div>
            )}
          </div>

          {totalRecs > 0 && (
            <div className="pos-street-recs">
              <div className="pos-street-row-head">
                <span className="lbl">Recommendation mix</span>
                <span className="n">{totalRecs} ratings</span>
              </div>
              <div className="pos-rec-bar">
                {dist
                  .filter((d) => d.v > 0)
                  .map((d) => (
                    <i
                      key={d.k}
                      style={{ width: (d.v / totalRecs) * 100 + "%", background: d.color }}
                      title={`${d.lbl}: ${d.v}`}
                    />
                  ))}
              </div>
              <div className="pos-rec-legend">
                {dist
                  .filter((d) => d.v > 0)
                  .map((d) => (
                    <span key={d.k}>
                      <i style={{ background: d.color }} />
                      {d.lbl} <b>{d.v}</b>
                    </span>
                  ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Dividend history ───────────────────────────────────────────────────────

function computeDividendStats(dividends: { date: string; amount: number }[]) {
  const now = Date.now();
  const yearAgo = new Date(now - 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const twoYearsAgo = new Date(now - 730 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const ttm = dividends.filter((d) => d.date >= yearAgo).reduce((s, d) => s + d.amount, 0);
  const prior = dividends
    .filter((d) => d.date >= twoYearsAgo && d.date < yearAgo)
    .reduce((s, d) => s + d.amount, 0);
  const growth = prior > 0 ? ((ttm - prior) / prior) * 100 : null;

  const data = dividends.slice(-20).map((d) => ({
    label: new Date(d.date + "T12:00:00Z").toLocaleDateString("en-US", {
      timeZone: "UTC",
      month: "short",
      year: "2-digit",
    }),
    amount: d.amount,
    recent: d.date >= yearAgo,
  }));

  return { ttm, growth, data };
}

export function DividendsPanel({
  md,
  currency,
  units,
}: {
  md: PositionMarketData | null;
  currency: string;
  /** Units held — enables the personal forward-income estimate. */
  units?: number | null;
}) {
  const dividends = md?.dividends ?? [];
  if (dividends.length === 0) return null;

  const { ttm, growth, data } = computeDividendStats(dividends);

  const annualIncome = units != null && units > 0 && ttm > 0 ? units * ttm : null;

  return (
    <div className="panel pos-divs">
      <div className="panel-head">
        <div className="panel-title">Dividend history</div>
        <div className="panel-meta">Per share · ex-date · {currency}</div>
      </div>
      <div className="panel-body">
        <div className="pos-divs-stats">
          <div>
            <span className="lbl">TTM / share</span>
            <span className="val">{formatMoney(ttm)}</span>
          </div>
          <div>
            <span className="lbl">Year-over-year growth</span>
            <span className={"val " + (growth == null ? "" : growth >= 0 ? "pos" : "neg")}>
              {growth == null ? "—" : (growth >= 0 ? "+" : "−") + Math.abs(growth).toFixed(1) + "%"}
            </span>
          </div>
          <div>
            <span className="lbl">Payments · 5Y</span>
            <span className="val">{dividends.length}</span>
          </div>
          {annualIncome != null && (
            <div className="mine">
              <span className="lbl">My est. annual income</span>
              <span className="val">
                {formatMoney(annualIncome, { digits: 0 })} <em>{currency} · units × TTM</em>
              </span>
            </div>
          )}
        </div>
        <div style={{ width: "100%", height: 120 }}>
          <OnScroll>
            <DividendsChart data={data} />
          </OnScroll>
        </div>
      </div>
    </div>
  );
}
