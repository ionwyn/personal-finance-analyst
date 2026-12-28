import type { SectorSlice } from "@/lib/investments/analytics-loader";

import { OnScroll } from "@/components/shared/on-scroll";
import { SectorChartDynamic } from "./sector-panel-dynamic";

// ─── Sector exposure — holdings MV weighted, donut chart ──────────────────

const SECTOR_COLORS = [
  "var(--cat-1)",
  "var(--cat-2)",
  "var(--cat-3)",
  "var(--cat-4)",
  "var(--cat-5)",
  "var(--cat-6)",
  "var(--cat-7)",
  "var(--cat-8)",
];

const money0 = (v: number) =>
  "$" + Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 });

const pnlLabel = (pnl: number | null, mv: number) => {
  if (pnl == null || mv === 0) return null;
  const sign = pnl >= 0 ? "+" : "−";
  const abs = Math.abs(pnl).toLocaleString("en-US", { maximumFractionDigits: 0 });
  const pct = (Math.abs(pnl / (mv - pnl)) * 100).toFixed(1);
  return { text: `${sign}$${abs} (${sign}${pct}%)`, positive: pnl >= 0 };
};

export function SectorPanel({ sectors }: { sectors: SectorSlice[] }) {
  if (sectors.length === 0) return null;

  const data = sectors.slice(0, 8).map((s, i) => ({
    ...s,
    color: SECTOR_COLORS[i % SECTOR_COLORS.length],
  }));

  return (
    <div className="panel" style={{ marginBottom: 16 }}>
      <div className="panel-head">
        <div className="panel-title">Sector exposure</div>
        <div className="panel-meta">DIRECT HOLDINGS · FUND LOOK-THROUGH NOT APPLIED</div>
      </div>
      <div className="panel-body">
        <div className="sector-donut-layout">
          <OnScroll width={160} height={160}>
            <SectorChartDynamic data={data} />
          </OnScroll>
          <div className="sector-legend">
            {data.map((s) => {
              const pl = pnlLabel(s.pnlCad, s.mvCad);
              return (
                <div key={s.name} className="sector-legend-row">
                  <i className="sw" style={{ background: s.color }} />
                  <span className="nm">{s.name}</span>
                  <span className="pct">{s.weightPct.toFixed(1)}%</span>
                  <span className="mv">{money0(s.mvCad)}</span>
                  {pl ? (
                    <span className={`pl ${pl.positive ? "pos" : "neg"}`}>{pl.text}</span>
                  ) : (
                    <span className="pl" />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
