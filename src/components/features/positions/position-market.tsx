"use client";

import { useState } from "react";
import {
  Area,
  ComposedChart,
  Line,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { formatMoney } from "@/lib/format";
import type { PositionMarketData, ReturnPeriod } from "@/lib/market-data";
import type { PositionDetail } from "@/lib/investments/types";

import { NoData } from "./no-data";
import { AiInsightsDeferred, DecisionDeferred } from "./position-deferred";

// A trade marker on the price chart (derived from synced activity).
export type ChartTrade = {
  type: string;
  tradeDate: string | null;
  price: number | null;
};

// Re-export AI/decision deferred so position-view only imports from here.
export { AiInsightsDeferred, DecisionDeferred };

// ─── Formatters ───────────────────────────────────────────────────────────
const money = (n: number, dp = 2) =>
  "$" +
  Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
const pct = (n: number, dp = 2) => (n >= 0 ? "+" : "−") + Math.abs(n).toFixed(dp) + "%";
const big = (n: number) =>
  n >= 1e12
    ? "$" + (n / 1e12).toFixed(2) + "T"
    : n >= 1e9
      ? "$" + (n / 1e9).toFixed(1) + "B"
      : n >= 1e6
        ? "$" + (n / 1e6).toFixed(0) + "M"
        : "$" + Math.round(n).toLocaleString();

// ─── Price chart ──────────────────────────────────────────────────────────

const RANGE_DAYS: Record<string, number> = { "1M": 30, "3M": 91, "6M": 182, "1Y": 365, All: 9999 };

function ChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: { value: number }[];
  label?: string;
}) {
  if (!active || !payload?.[0]) return null;
  return (
    <div className="tt">
      <div className="tt-label">{label}</div>
      <div className="tt-row">
        <span className="k">
          <i className="tt-sw" style={{ background: "var(--invest)" }} />
          Close
        </span>
        <span className="v">{formatMoney(payload[0].value)}</span>
      </div>
    </div>
  );
}

export function PriceChart({
  md,
  avgNative,
  activity = [],
}: {
  md: PositionMarketData | null;
  avgNative: number | null;
  activity?: ChartTrade[];
}) {
  const [range, setRange] = useState("6M");
  const [showCost, setShowCost] = useState(true);
  const [showSma, setShowSma] = useState(false);

  if (!md || md.series.length === 0) {
    return <NoData>There&rsquo;s no price history for this one right now.</NoData>;
  }

  const ranges = ["1M", "3M", "6M", "1Y", "All"];
  const cutDays = RANGE_DAYS[range] ?? 182;
  // Use a fixed reference time so this is computed once per render cycle, not
  // as a side effect inside a map/filter that would trigger on every call.
  const nowMs = md.series.at(-1) ? new Date(md.series.at(-1)!.date + "T12:00:00Z").getTime() : 0;
  const cutDate = new Date(nowMs - cutDays * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const data = md.series.filter((s) => s.date >= cutDate);

  const prices = data.map((d) => d.close);
  const minPx = Math.min(...prices, avgNative ?? Infinity);
  const maxPx = Math.max(...prices, avgNative ?? -Infinity);
  const pad = (maxPx - minPx) * 0.08 || 1;

  const q = md.quote;
  const t = md.technicals;
  const high52w = q?.high52w;
  const low52w = q?.low52w;
  const fromHigh = high52w && q?.price ? ((q.price - high52w) / high52w) * 100 : null;
  const vsCost =
    avgNative != null && q?.price != null ? ((q.price - avgNative) / avgNative) * 100 : null;

  // Map trade activity to chart markers.
  const trades = activity
    .filter((a) => a.type === "BUY" || a.type === "SELL")
    .filter((a) => a.tradeDate != null && a.tradeDate.slice(0, 10) >= cutDate)
    .map((a) => {
      const date = a.tradeDate!.slice(0, 10);
      const pt = data.find((d) => d.date >= date);
      return pt ? { ...a, chartDate: pt.date, mPx: a.price ?? pt.close } : null;
    })
    .filter(Boolean) as { type: string; chartDate: string; mPx: number }[];

  return (
    <div className="pos-chart-wrap">
      <div className="pos-chart-toolbar">
        <div className="pos-tf">
          {ranges.map((r) => (
            <button
              key={r}
              type="button"
              className={r === range ? "on" : ""}
              onClick={() => setRange(r)}
            >
              {r}
            </button>
          ))}
        </div>
        <span style={{ flex: 1 }} />
        <div className="pos-overlays">
          {avgNative != null && (
            <button
              type="button"
              className={"pos-toggle " + (showCost ? "on" : "")}
              onClick={() => setShowCost((v) => !v)}
            >
              <i className="dot" style={{ background: "var(--text-2)" }} />
              My avg cost
            </button>
          )}
          {t.sma50 != null && (
            <button
              type="button"
              className={"pos-toggle " + (showSma ? "on" : "")}
              onClick={() => setShowSma((v) => !v)}
            >
              <i className="dot" style={{ background: "var(--info)" }} />
              50D MA
            </button>
          )}
        </div>
      </div>
      <div style={{ width: "100%", height: 280 }}>
        <ResponsiveContainer initialDimension={{ width: 1, height: 1 }}>
          <ComposedChart data={data} margin={{ top: 14, right: 8, bottom: 0, left: -8 }}>
            <defs>
              <linearGradient id="pxFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--invest)" stopOpacity={0.22} />
                <stop offset="100%" stopColor="var(--invest)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis
              dataKey="date"
              tickLine={false}
              axisLine={false}
              interval={Math.floor(data.length / 6)}
              tick={{ fontSize: 12, fill: "var(--text-3)" }}
              tickFormatter={(v: string) => {
                const d = new Date(v + "T12:00:00Z");
                return d.toLocaleString("en-US", { month: "short", day: "numeric" });
              }}
            />
            <YAxis
              domain={[minPx - pad, maxPx + pad]}
              tickLine={false}
              axisLine={false}
              width={48}
              tick={{ fontSize: 12, fill: "var(--text-3)" }}
              tickFormatter={(v: number) => formatMoney(v, { digits: 0 })}
            />
            <Tooltip content={<ChartTooltip />} />
            <Area type="monotone" dataKey="close" stroke="none" fill="url(#pxFill)" />
            <Line
              type="monotone"
              dataKey="close"
              stroke="var(--invest)"
              strokeWidth={1.6}
              dot={false}
            />
            {showCost && avgNative != null && (
              <ReferenceLine
                y={avgNative}
                stroke="var(--text-2)"
                strokeDasharray="4 3"
                label={{
                  value: `My cost ${formatMoney(avgNative)}`,
                  position: "insideTopRight",
                  fill: "var(--text-2)",
                  fontSize: 12,
                  offset: 8,
                }}
              />
            )}
            {showSma && t.sma50 != null && (
              <ReferenceLine
                y={t.sma50}
                stroke="var(--info)"
                strokeDasharray="2 2"
                label={{
                  value: `50D ${t.sma50.toFixed(0)}`,
                  position: "insideTopLeft",
                  fill: "var(--info)",
                  fontSize: 12,
                }}
              />
            )}
            {trades.map((m, i) => (
              <ReferenceDot
                key={i}
                x={m.chartDate}
                y={m.mPx}
                r={5}
                fill={m.type === "BUY" ? "var(--pos)" : "var(--neg)"}
                stroke="var(--bg)"
                strokeWidth={2}
              />
            ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="pos-chart-foot">
        <div className="pos-chart-stats">
          <span>
            <span className="lbl">52-week range</span>{" "}
            <span className="v">
              {low52w != null && high52w != null
                ? `${formatMoney(low52w)} – ${formatMoney(high52w)}`
                : "—"}
            </span>
          </span>
          <span>
            <span className="lbl">From high</span>{" "}
            <span className={"v " + (fromHigh != null && fromHigh < 0 ? "neg" : "")}>
              {fromHigh != null ? pct(fromHigh, 1) : "—"}
            </span>
          </span>
          <span>
            <span className="lbl">Vs my cost</span>{" "}
            <span className={"v " + (vsCost != null ? (vsCost >= 0 ? "pos" : "neg") : "")}>
              {vsCost != null ? pct(vsCost, 1) : "—"}
            </span>
          </span>
          {t.rsi14 != null && (
            <span>
              <span className="lbl">RSI(14)</span> <span className="v">{t.rsi14.toFixed(1)}</span>
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Return by period ─────────────────────────────────────────────────────

export function ReturnPeriods({
  mvCad,
  periods,
}: {
  mvCad: number;
  periods: ReturnPeriod[] | null;
}) {
  if (!periods || periods.every((pd) => pd.returnPct == null)) {
    return (
      <NoData>Returns by period need a price history, and this one has none right now.</NoData>
    );
  }

  return (
    <div className="pos-perf-periods">
      <div className="pos-perf-periods-head">
        <span>Return by period</span>
        <span className="pos-eyebrow">% return · on current market value · CAD-equiv</span>
      </div>
      <div className="pos-perf-periods-row">
        {periods.map((pd) => {
          const pos = (pd.returnPct ?? 0) >= 0;
          const nominalCad = pd.returnPct != null ? mvCad - mvCad / (1 + pd.returnPct / 100) : null;
          return (
            <div key={pd.label} className="pos-perf-pd">
              <div className="pd-lbl">{pd.label}</div>
              <div className={"pd-val " + (pos ? "pos" : "neg")}>
                {pd.returnPct == null
                  ? "—"
                  : (pos ? "+" : "−") + Math.abs(pd.returnPct).toFixed(1) + "%"}
              </div>
              <div className={"pd-bar " + (pos ? "pos" : "neg")}>
                <i style={{ width: Math.min(Math.abs(pd.returnPct ?? 0) * 1.6, 100) + "%" }} />
              </div>
              <div className={"pd-nom " + (pos ? "pos" : "neg")}>
                {nominalCad == null ? "—" : formatMoney(nominalCad, { sign: true, digits: 0 })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Fundamentals ─────────────────────────────────────────────────────────

export function FundamentalsLive({
  md,
  isFund,
}: {
  md: PositionMarketData | null;
  isFund: boolean;
}) {
  if (!md?.fundamentals) {
    return (
      <NoData title={isFund ? "Fund profile" : "Fundamentals"}>
        There are no figures for this one right now. Canadian listings and funds often have fewer.
      </NoData>
    );
  }
  const f = md.fundamentals;
  const q = md.quote;

  const fmtPct = (v: number | null) => (v == null ? "—" : pct(v, 1));
  const fmtX = (v: number | null, dp = 1) => (v == null ? "—" : v.toFixed(dp) + "×");

  const cells: [string, string, string][] = isFund
    ? [
        ["Net assets", f.aum != null ? big(f.aum) : "—", "AUM"],
        [
          "Expense ratio",
          f.expenseRatioPct != null ? f.expenseRatioPct.toFixed(2) + "%" : "—",
          "MER",
        ],
        [
          "Dividend yield",
          f.dividendYieldPct != null ? f.dividendYieldPct.toFixed(2) + "%" : "—",
          "trailing",
        ],
        ["Market cap", q?.marketCap != null ? big(q.marketCap) : "—", "issuer"],
      ]
    : [
        ["Market cap", q?.marketCap != null ? big(q.marketCap) : "—", "current"],
        ["P/E (TTM)", fmtX(f.peRatio), "trailing"],
        ["P/E (Fwd)", fmtX(f.forwardPe), "consensus"],
        ["EV/EBITDA", fmtX(f.evEbitda), "trailing"],
        ["Revenue growth", fmtPct(f.revenueGrowthPct), "TTM YoY"],
        ["EPS growth", fmtPct(f.epsGrowthPct), "TTM YoY"],
        ["Gross margin", f.grossMarginPct != null ? f.grossMarginPct.toFixed(1) + "%" : "—", "TTM"],
        [
          "Operating margin",
          f.operatingMarginPct != null ? f.operatingMarginPct.toFixed(1) + "%" : "—",
          "TTM",
        ],
        ["Free cash flow", f.freeCashFlow != null ? big(Math.abs(f.freeCashFlow)) : "—", "TTM"],
        [
          "Dividend yield",
          f.dividendYieldPct != null ? f.dividendYieldPct.toFixed(2) + "%" : "—",
          "trailing",
        ],
      ];

  const metaLabel = isFund ? "Fund data" : "Via Yahoo Finance";

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="panel-title">{isFund ? "Fund profile" : "Fundamentals"}</div>
        <div className="panel-meta">{metaLabel}</div>
      </div>
      <div className="panel-body" style={{ padding: 0 }}>
        <div className="pos-fund-grid">
          {cells.map(([l, v, sub]) => (
            <div key={l} className="pos-fund-cell">
              <div className="lbl">{l}</div>
              <div className="val">{v}</div>
              <div className="sub">{sub}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── Technicals ───────────────────────────────────────────────────────────

export function TechnicalsPanel({ md }: { md: PositionMarketData | null }) {
  const [open, setOpen] = useState(false);
  const t = md?.technicals;
  const q = md?.quote;

  if (!t || (t.sma50 == null && t.sma200 == null && t.rsi14 == null)) {
    return (
      <NoData title="Technicals">There isn&rsquo;t enough price history to work these out.</NoData>
    );
  }

  const rangePos =
    q?.high52w != null && q?.low52w != null && q?.price != null
      ? ((q.price - q.low52w) / (q.high52w - q.low52w)) * 100
      : null;

  return (
    <div className="panel">
      <div className="panel-head" onClick={() => setOpen((o) => !o)} style={{ cursor: "pointer" }}>
        <div className="panel-title">Technicals</div>
        <div className="panel-meta">
          {open ? "Hide" : "Show"} · secondary for long-hold investors
        </div>
      </div>
      {open && (
        <div className="panel-body">
          <div className="pos-tech-grid">
            {t.sma50 != null && (
              <div className="pos-tech-cell">
                <div className="lbl">50-day MA</div>
                <div className="val">{money(t.sma50)}</div>
                <div className={"sub " + (q?.price != null && q.price >= t.sma50 ? "pos" : "")}>
                  {q?.price != null
                    ? pct(((q.price - t.sma50) / t.sma50) * 100, 1) + " vs price"
                    : "—"}
                </div>
              </div>
            )}
            {t.sma200 != null && (
              <div className="pos-tech-cell">
                <div className="lbl">200-day MA</div>
                <div className="val">{money(t.sma200)}</div>
                <div className={"sub " + (q?.price != null && q.price >= t.sma200 ? "pos" : "")}>
                  {q?.price != null
                    ? pct(((q.price - t.sma200) / t.sma200) * 100, 1) + " vs price"
                    : "—"}
                </div>
              </div>
            )}
            {t.rsi14 != null && (
              <div className="pos-tech-cell rsi-cell">
                <div className="lbl">RSI(14)</div>
                <div className="val">{t.rsi14.toFixed(1)}</div>
                <div className="rsi-bar">
                  <span className="zone under" />
                  <span className="zone neutral" />
                  <span className="zone over" />
                  <i className="pin" style={{ left: t.rsi14 + "%" }} />
                </div>
                <div className="sub">
                  {t.rsi14 > 70 ? "overbought" : t.rsi14 < 30 ? "oversold" : "neutral"} · 30/70
                  bands
                </div>
              </div>
            )}
            {rangePos != null && q?.high52w != null && q?.low52w != null && (
              <div className="pos-tech-cell">
                <div className="lbl">52-week range</div>
                <div className="val">
                  {formatMoney(q.low52w, { digits: 0 })} – {formatMoney(q.high52w, { digits: 0 })}
                </div>
                <div className="range-bar">
                  <i className="pin" style={{ left: Math.max(0, Math.min(100, rangePos)) + "%" }} />
                </div>
                <div className="sub">at {rangePos.toFixed(0)}% of range</div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── News & events ─────────────────────────────────────────────────────────

const TAG_COLOR: Record<string, string> = {
  DIVIDEND: "var(--pos)",
  ANALYST: "var(--cat-4)",
  EARNINGS: "var(--invest)",
  REGULATORY: "var(--neg)",
  "M&A": "var(--cat-1)",
  PRODUCT: "var(--cat-3)",
  SECTOR: "var(--info)",
  NEWS: "var(--text-3)",
};

const RELEVANCE_LABEL: Record<string, string> = {
  high: "● High relevance",
  med: "● Medium",
  low: "○ Low",
};

function eventLabel(iso: string): { label: string; soon: boolean } {
  const d = new Date(iso);
  const days = Math.round((d.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
  const label = d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  return { label, soon: days >= 0 && days <= 21 };
}

function EventsRail({ events }: { events: NonNullable<PositionDetail["marketData"]>["events"] }) {
  if (!events) return null;
  const rows: { lbl: string; iso: string | null }[] = [
    { lbl: "Next earnings", iso: events.nextEarnings },
    { lbl: "Ex-dividend", iso: events.exDividend },
    { lbl: "Dividend paid", iso: events.dividendDate },
  ].filter((r) => r.iso != null);
  if (rows.length === 0) return null;
  return (
    <div className="pos-events-rail">
      {rows.map((r) => {
        const { label, soon } = eventLabel(r.iso!);
        return (
          <div key={r.lbl} className={"pos-event " + (soon ? "soon" : "")}>
            <span className="pos-event-lbl">{r.lbl}</span>
            <span className="pos-event-date">{label}</span>
          </div>
        );
      })}
    </div>
  );
}

export function NewsList({
  md,
  symbol,
  name,
}: {
  md: PositionMarketData | null;
  symbol: string;
  name: string | null;
}) {
  const news = md?.news ?? [];
  const events = md?.events ?? null;
  if (news.length === 0 && !events) {
    return (
      <NoData title="News &amp; events">
        No recent headlines or coming dates for {name ?? symbol}.
      </NoData>
    );
  }

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="panel-title">News &amp; events</div>
        <div className="panel-meta">Via Yahoo Finance · relevance-ranked</div>
      </div>
      {events ? (
        <div className="panel-body" style={{ paddingBottom: 0 }}>
          <EventsRail events={events} />
        </div>
      ) : null}
      <div className="panel-body flush">
        {news.length === 0 ? (
          <div style={{ padding: "20px 16px", color: "var(--text-3)", fontSize: 13 }}>
            No relevant headlines found for this holding.
          </div>
        ) : (
          <div className="pos-news-list">
            {news.map((n, i) => {
              const dateStr = n.publishedAt
                ? new Date(n.publishedAt).toLocaleDateString("en-US", {
                    month: "short",
                    day: "2-digit",
                    timeZone: "UTC",
                  })
                : "—";
              return (
                <a
                  key={i}
                  className="pos-news-row"
                  href={n.url ?? "#"}
                  target={n.url ? "_blank" : undefined}
                  rel="noopener noreferrer"
                  onClick={n.url ? undefined : (e) => e.preventDefault()}
                >
                  <div className="pos-news-date">
                    <span className="d">{dateStr}</span>
                    <span className="s">{n.source ?? "News"}</span>
                  </div>
                  <div className="pos-news-body">
                    <div className="pos-news-title">{n.title}</div>
                    <div className="pos-news-meta">
                      <span
                        className="pos-news-tag"
                        style={{ color: TAG_COLOR[n.tag] ?? "var(--text-3)" }}
                      >
                        {n.tag}
                      </span>
                      <span className={"pos-news-rel " + n.relevance}>
                        {RELEVANCE_LABEL[n.relevance]}
                      </span>
                    </div>
                  </div>
                  <span style={{ width: 12, height: 12, color: "var(--text-3)" }}>›</span>
                </a>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
