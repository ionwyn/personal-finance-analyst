"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import chart from "@/components/shared/charts.module.scss";
import type { QueryResults } from "@/lib/telemetry/contract/queries";

import { formatCount } from "./format";

type Minute = QueryResults["live"]["minutes"][number];
type Point = { ago: number; events: number };

const agoLabel = (ago: number) => (ago === 0 ? "now" : `${ago} min ago`);

function MinuteTooltip({ active, payload }: { active?: boolean; payload?: { payload?: Point }[] }) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div className={chart.tt}>
      <div className={chart.ttLabel}>
        {point.ago === 0 ? "This minute, so far" : agoLabel(point.ago)}
      </div>
      <div className={chart.ttRow}>
        <span className={chart.ttKey}>Events</span>
        <span className={chart.ttVal}>{formatCount(point.events)}</span>
      </div>
    </div>
  );
}

const TICK = { fontSize: 10, fill: "var(--text-3)", fontFamily: "var(--font-mono)" } as const;

export function MinuteChart({ minutes }: { minutes: Minute[] }) {
  const points: Point[] = minutes.map(({ events }, i) => ({ ago: minutes.length - 1 - i, events }));
  return (
    <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 1, height: 1 }}>
      <BarChart
        data={points}
        margin={{ top: 6, right: 8, bottom: 0, left: -12 }}
        barCategoryGap={2}
      >
        <CartesianGrid vertical={false} stroke="var(--border-subtle)" />
        <XAxis
          dataKey="ago"
          ticks={[59, 45, 30, 15, 0]}
          interval={0}
          tickFormatter={agoLabel}
          tickLine={false}
          axisLine={false}
          tick={TICK}
        />
        <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={TICK} width={48} />
        <Tooltip content={<MinuteTooltip />} cursor={{ fill: "var(--surface-2)" }} />
        <Bar dataKey="events" fill="var(--info)" radius={[2, 2, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
