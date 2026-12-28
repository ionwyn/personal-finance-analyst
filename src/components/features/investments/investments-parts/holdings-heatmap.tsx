"use client";

import { useMemo } from "react";
import { Treemap, ResponsiveContainer, type TreemapNode } from "recharts";

import { formatMoney } from "@/lib/format";
import type { InvestmentPosition } from "@/lib/investments/types";

import { mergePositionsBySymbol } from "./merge-positions";

/** Neutral at zero, and fuller the more a holding gained or lost. Full at 25%. */
function plColor(plPct: number | null): string {
  if (!plPct) return "var(--surface-3)";
  const strength = Math.round(10 + Math.min(Math.abs(plPct) / 25, 1) * 35);
  return `color-mix(in srgb, var(${plPct > 0 ? "--pos" : "--neg"}) ${strength}%, var(--surface-3))`;
}

const LINE = 16;

/** The largest text that fits a cell. The full figures are always in the title. */
function cellText(name: string, width: number, height: number) {
  const symbolSize = Math.min(width, height) >= 96 ? 16 : 12;
  const showSymbol = width >= name.length * symbolSize * 0.68 + 8 && height >= LINE + 6;
  const showPct = showSymbol && width >= 52 && height >= LINE * 2 + 8;
  return { symbolSize, showSymbol, showPct };
}

// ─── Cell renderer (created as closure to capture isSectorMode) ───────────────

type ExtraFields = {
  plPct?: number | null;
  mvCAD?: number;
  isSectorGroup?: boolean;
  sectorLabel?: string;
};

function makeRenderer(isSectorMode: boolean) {
  return function renderCell(props: TreemapNode) {
    const { x, y, width, height, depth, name } = props;
    const { plPct, mvCAD, isSectorGroup, sectorLabel } = props as unknown as ExtraFields;

    if (depth === 0 || width < 2 || height < 2) return <g />;

    // Sector group: crisp neutral border, no color, renders under position cells
    if (isSectorGroup) {
      return (
        <g>
          <rect
            x={x}
            y={y}
            width={width}
            height={height}
            fill="none"
            stroke="var(--border-strong)"
            strokeWidth={4}
          />
        </g>
      );
    }

    // Position cell
    const margin = isSectorMode ? 3 : 1;
    const fill = plColor(plPct ?? null);
    const cx = x + width / 2;
    const cy = y + height / 2;
    const { symbolSize, showSymbol, showPct } = cellText(
      String(name),
      width - margin * 2,
      height - margin * 2
    );
    const pctStr = plPct != null ? `${plPct >= 0 ? "+" : "−"}${Math.abs(plPct).toFixed(1)}%` : null;

    return (
      <g>
        <title>
          {name}
          {mvCAD != null ? ` · ${formatMoney(mvCAD)}` : ""}
          {pctStr ? ` · Total P&L ${pctStr}` : " · No cost basis"}
        </title>
        <rect
          x={x + margin}
          y={y + margin}
          width={Math.max(0, width - margin * 2)}
          height={Math.max(0, height - margin * 2)}
          fill={fill}
          rx={4}
        />

        {/* Sector label: top-left chip on the largest cell of each sector */}
        {sectorLabel && width > margin * 2 + 55 && (
          <>
            <rect
              x={x + margin + 2}
              y={y + margin + 2}
              width={Math.min(width - margin * 2 - 6, sectorLabel.length * 8.6 + 12)}
              height={18}
              fill="var(--surface)"
              rx={4}
            />
            <text
              x={x + margin + 7}
              y={y + margin + 15}
              fontSize={12}
              fill="var(--text)"
              style={{ userSelect: "none" }}
            >
              {sectorLabel}
            </text>
          </>
        )}

        {/* Symbol */}
        {showSymbol && (
          <text
            x={cx}
            y={cy - (showPct && pctStr ? LINE / 2 : 0)}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={symbolSize}
            fontWeight={600}
            fill="var(--text)"
            style={{ userSelect: "none", pointerEvents: "none" }}
          >
            {name}
          </text>
        )}

        {/* P&L % */}
        {showPct && pctStr && (
          <text
            x={cx}
            y={cy + LINE / 2}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={12}
            fill="var(--text)"
            style={{ userSelect: "none", pointerEvents: "none" }}
          >
            {pctStr}
          </text>
        )}
      </g>
    );
  };
}

// ─── Component ────────────────────────────────────────────────────────────────

export type HeatmapGroupBy = "mv" | "sector";

export type HoldingsHeatmapProps = {
  rows: InvestmentPosition[];
  sectorBySymbol: Record<string, string>;
  groupBy: HeatmapGroupBy;
  onNavigate: (symbol: string) => void;
};

export function HoldingsHeatmap({
  rows,
  sectorBySymbol,
  groupBy,
  onNavigate,
}: HoldingsHeatmapProps) {
  const merged = useMemo(() => mergePositionsBySymbol(rows), [rows]);
  const isSectorMode = groupBy === "sector";

  const treeData = useMemo(() => {
    if (!isSectorMode) {
      return merged.map((p) => ({
        name: p.symbol,
        value: p.mvCAD,
        plPct: p.plPct,
        mvCAD: p.mvCAD,
      }));
    }

    // Group by sector, sorted by aggregate MV desc
    const groups = new Map<string, InvestmentPosition[]>();
    for (const p of merged) {
      const sector = sectorBySymbol[p.symbol] ?? "Unclassified";
      const existing = groups.get(sector) ?? [];
      existing.push(p);
      groups.set(sector, existing);
    }

    const sorted = [...groups.entries()].sort(
      (a, b) => b[1].reduce((s, p) => s + p.mvCAD, 0) - a[1].reduce((s, p) => s + p.mvCAD, 0)
    );

    return sorted.map(([sector, positions]) => {
      const byMv = [...positions].sort((a, b) => b.mvCAD - a.mvCAD);
      return {
        name: sector,
        isSectorGroup: true,
        children: byMv.map((p, idx) => ({
          name: p.symbol,
          value: p.mvCAD,
          plPct: p.plPct,
          mvCAD: p.mvCAD,
          // Attach sector label to the first (largest) position cell
          sectorLabel: idx === 0 ? sector : undefined,
        })),
      };
    });
  }, [merged, sectorBySymbol, isSectorMode]);

  const renderer = useMemo(() => makeRenderer(isSectorMode), [isSectorMode]);

  if (merged.length === 0) {
    return (
      <div className="panel">
        <div
          className="panel-body"
          style={{
            padding: "48px 20px",
            textAlign: "center",
            color: "var(--text-3)",
            fontSize: 13,
          }}
        >
          No holdings to display
        </div>
      </div>
    );
  }

  return (
    <div className="heatmap-wrap">
      <div className="panel">
        <div className="panel-head">
          <div className="panel-title">
            {isSectorMode ? "Holdings by sector" : "Holdings"} · {merged.length}
          </div>
          <div className="panel-meta">Size = market value (CAD) · colour = total P&L %</div>
        </div>
        <div className="panel-body flush">
          <ResponsiveContainer width="100%" height={480}>
            <Treemap
              data={treeData}
              dataKey="value"
              content={renderer}
              isAnimationActive={false}
              onClick={(node) => {
                if (node.depth > 0 && node.children === null) {
                  onNavigate(node.name as string);
                }
              }}
              style={{ cursor: "pointer" }}
            />
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
