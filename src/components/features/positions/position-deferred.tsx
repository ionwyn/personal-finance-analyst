"use client";

import { DeferredOverlay } from "@/components/ui";
import type { PositionDetail } from "@/lib/investments/types";

// Sections whose source doesn't exist yet. The real design is shown dimmed under a
// "not active yet" note. A section that merely has no figures for one security
// uses <NoData> instead.

export function DecisionDeferred({ p }: { p: PositionDetail }) {
  const cases = [
    { k: "bull", lbl: "Bull case", color: "var(--pos)", bg: "var(--pos-bg)" },
    { k: "base", lbl: "Base case", color: "var(--info)", bg: "rgba(96,165,250,0.08)" },
    { k: "bear", lbl: "Bear case", color: "var(--neg)", bg: "var(--neg-bg)" },
  ];
  return (
    <DeferredOverlay label="AI analysis pending review" hint="Deferred for compliance review">
      <div className="pos-cases">
        <div className="pos-cases-prob">
          {cases.map((c) => (
            <div
              key={c.k}
              className="pos-cases-prob-seg"
              style={{ width: "33.3%", background: c.color }}
            >
              <span>{c.lbl.toUpperCase()}</span>
            </div>
          ))}
        </div>
        <div className="pos-cases-grid">
          {cases.map((c) => (
            <div
              key={c.k}
              className={"pos-case " + c.k}
              style={{ "--case-color": c.color, "--case-bg": c.bg } as React.CSSProperties}
            >
              <div className="pos-case-head">
                <span className="pos-case-lbl">{c.lbl}</span>
                <span className="pos-case-pt">—</span>
              </div>
              <ul>
                <li>Scenario analysis for {p.symbol} will appear here.</li>
                <li>Generated commentary is pending compliance review.</li>
              </ul>
              <div className="pos-case-foot">
                <span>SUPPORTED BY</span>
                <span className="ev">—</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </DeferredOverlay>
  );
}

export function AiInsightsDeferred({ symbol }: { symbol: string }) {
  return (
    <div className="rail-card">
      <div className="rail-head">
        <div className="rail-title">AI INSIGHTS</div>
        <span className="rail-meta">{symbol}</span>
      </div>
      <DeferredOverlay label="AI insights pending" hint="Deferred for compliance review">
        <div className="pos-insights">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="pos-insight"
              style={
                {
                  "--ins-color": "var(--info)",
                  "--ins-bg": "rgba(96,165,250,0.08)",
                } as React.CSSProperties
              }
            >
              <span className="pos-insight-icon">i</span>
              <div>
                <div className="pos-insight-title">Insight headline</div>
                <div className="pos-insight-body">
                  Position-specific commentary will appear here once analysis is enabled.
                </div>
              </div>
            </div>
          ))}
        </div>
      </DeferredOverlay>
    </div>
  );
}
