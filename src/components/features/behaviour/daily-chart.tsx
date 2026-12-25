"use client";

import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import chart from "@/components/shared/charts.module.scss";
import type { QueryResults } from "@/lib/telemetry/contract/queries";

import { formatCount } from "./format";

type Day = QueryResults["overview"]["daily"][number];
/** Today is drawn as a point of its own: half a day on the line would look like a fall. */
type Point = Day & { finished: number | null; soFar: number | null };

const dayLabel = (day: string) =>
  new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" }).format(
    new Date(`${day}T00:00:00Z`)
  );

function DayTooltip({ active, payload }: { active?: boolean; payload?: { payload?: Point }[] }) {
  const day = payload?.[0]?.payload;
  if (!active || !day) return null;
  return (
    <div className={chart.tt}>
      <div className={chart.ttLabel}>
        {dayLabel(day.day)}
        {day.soFar === null ? "" : ", so far"}
      </div>
      <div className={chart.ttRow}>
        <span className={chart.ttKey}>People</span>
        <span className={chart.ttVal}>{formatCount(day.people)}</span>
      </div>
      <div className={chart.ttRow}>
        <span className={chart.ttKey}>Visits</span>
        <span className={chart.ttVal}>{formatCount(day.sessions)}</span>
      </div>
    </div>
  );
}

const TICK = { fontSize: 10, fill: "var(--text-3)", fontFamily: "var(--font-mono)" } as const;

/** The last day is today. */
export function DailyPeopleChart({ days }: { days: Day[] }) {
  const points: Point[] = days.map((day, i) => {
    const today = i === days.length - 1;
    return { ...day, finished: today ? null : day.people, soFar: today ? day.people : null };
  });
  return (
    <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 1, height: 1 }}>
      <LineChart data={points} margin={{ top: 6, right: 8, bottom: 0, left: -12 }}>
        <CartesianGrid vertical={false} stroke="var(--border-subtle)" />
        <XAxis
          dataKey="day"
          tickFormatter={dayLabel}
          tickLine={false}
          axisLine={false}
          tick={TICK}
          minTickGap={28}
        />
        <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={TICK} width={42} />
        <Tooltip
          content={<DayTooltip />}
          cursor={{ stroke: "var(--border-strong)", strokeWidth: 1 }}
        />
        <Line
          type="linear"
          dataKey="finished"
          stroke="var(--info)"
          strokeWidth={2}
          dot={false}
          activeDot={{ r: 4, fill: "var(--info)", stroke: "var(--surface)", strokeWidth: 2 }}
          isAnimationActive={false}
        />
        <Line
          dataKey="soFar"
          stroke="none"
          dot={{ r: 4, fill: "var(--surface)", stroke: "var(--info)", strokeWidth: 2 }}
          activeDot={{ r: 4, fill: "var(--info)", stroke: "var(--surface)", strokeWidth: 2 }}
          isAnimationActive={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
