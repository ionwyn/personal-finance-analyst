"use client";

import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import chartStyles from "@/components/shared/charts.module.scss";
import { formatCurrency, formatMonthDay } from "@/lib/format";
import type { PayoffResult, PayoffStrategy } from "@/lib/planning/debt";
import { eventName, type ForecastPoint } from "@/lib/planning/forecast";
import type { LongTermResult } from "@/lib/planning/longterm";

const AXIS_TICK = { fontSize: 12, fill: "var(--text-3)" } as const;
const CURSOR = { stroke: "var(--border-strong)" } as const;

/** Labels come from "YYYY-MM-DD"; noon keeps them on the same day in any timezone. */
const dayLabel = (iso: string) => formatMonthDay(`${iso}T12:00:00`);

export function moneyTick(value: number) {
  const abs = Math.abs(value);
  const sign = value < 0 ? "−" : "";
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 10_000) return `${sign}$${Math.round(abs / 1000)}k`;
  if (abs >= 1000) return `${sign}$${(abs / 1000).toFixed(1).replace(".0", "")}k`;
  return `${sign}$${Math.round(abs)}`;
}

function Row({ name, value, color }: { name: string; value: string; color?: string }) {
  return (
    <div className={chartStyles.ttRow}>
      <span className={chartStyles.ttKey}>
        {color ? <i className={chartStyles.ttSw} style={{ background: color }} /> : null}
        {name}
      </span>
      <span className={chartStyles.ttVal}>{value}</span>
    </div>
  );
}

type TooltipProps<T> = { active?: boolean; payload?: { payload?: T }[] };

function ForecastTooltip({ active, payload }: TooltipProps<ForecastPoint>) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div className={chartStyles.tt}>
      <div className={chartStyles.ttLabel}>{dayLabel(point.date)}</div>
      <Row name="Balance" value={formatCurrency(point.balance)} color="var(--text-2)" />
      <Row name="Likely range" value={`${moneyTick(point.low)} to ${moneyTick(point.high)}`} />
      {point.events.map((event, index) => (
        <Row
          key={`${event.label}-${index}`}
          name={eventName(event)}
          value={`${event.amount > 0 ? "+" : "−"}${formatCurrency(Math.abs(event.amount))}`}
        />
      ))}
    </div>
  );
}

export function ForecastChart({ points, cushion }: { points: ForecastPoint[]; cushion: number }) {
  const today = points[0];
  return (
    <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 1, height: 1 }}>
      <ComposedChart data={points} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border-subtle)" />
        <XAxis
          dataKey="date"
          tickLine={false}
          axisLine={false}
          tick={AXIS_TICK}
          tickFormatter={dayLabel}
          minTickGap={48}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          tick={AXIS_TICK}
          tickFormatter={moneyTick}
          width={52}
        />
        <Tooltip content={<ForecastTooltip />} cursor={CURSOR} />
        <Area
          dataKey={(point: ForecastPoint) => [point.low, point.high]}
          stroke="none"
          fill="var(--text-3)"
          fillOpacity={0.18}
          isAnimationActive={false}
          activeDot={false}
        />
        <ReferenceLine y={0} stroke="var(--border-strong)" />
        {cushion > 0 ? (
          <ReferenceLine
            y={cushion}
            stroke="var(--warn)"
            strokeDasharray="4 4"
            label={{
              value: "Your cushion",
              position: "insideBottomLeft",
              fill: "var(--text-3)",
              fontSize: 12,
            }}
          />
        ) : null}
        <Line
          dataKey="balance"
          stroke="var(--text-2)"
          strokeWidth={2}
          dot={false}
          isAnimationActive={false}
          activeDot={{ r: 4, fill: "var(--text)", stroke: "var(--surface)", strokeWidth: 2 }}
        />
        {/* Today's bar, as in the logo. */}
        {today ? (
          <ReferenceLine
            segment={[
              { x: today.date, y: 0 },
              { x: today.date, y: today.balance },
            ]}
            stroke="var(--accent)"
            strokeWidth={5}
            strokeLinecap="round"
          />
        ) : null}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export type DebtSeries = { key: PayoffStrategy; label: string; color: string };
type DebtRow = { month: number } & Partial<Record<PayoffStrategy, number>>;

function DebtTooltip({
  active,
  payload,
  series,
}: TooltipProps<DebtRow> & { series: DebtSeries[] }) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className={chartStyles.tt}>
      <div className={chartStyles.ttLabel}>{row.month === 0 ? "Today" : `Month ${row.month}`}</div>
      {series.map(({ key, label, color }) =>
        row[key] === undefined ? null : (
          <Row key={key} name={label} value={formatCurrency(row[key])} color={color} />
        )
      )}
    </div>
  );
}

export function DebtChart({ results, series }: { results: PayoffResult[]; series: DebtSeries[] }) {
  // Follow the focused plans to the end, but don't let decades of minimum
  // payments squash them into the left edge.
  const focused = results.filter((r) => r.strategy !== "minimum");
  const months = Math.max(6, Math.ceil(Math.max(...focused.map((r) => r.balances.length)) * 1.5));
  const rows: DebtRow[] = Array.from({ length: months }, (_, month) => {
    const row: DebtRow = { month };
    for (const result of results) {
      row[result.strategy] = result.balances[month] ?? (result.months === null ? undefined : 0);
    }
    return row;
  });

  return (
    <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 1, height: 1 }}>
      <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border-subtle)" />
        <XAxis
          dataKey="month"
          tickLine={false}
          axisLine={false}
          tick={AXIS_TICK}
          tickFormatter={(month: number) => (month === 0 ? "Today" : `${month} mo`)}
          minTickGap={40}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          tick={AXIS_TICK}
          tickFormatter={moneyTick}
          width={52}
        />
        <Tooltip content={<DebtTooltip series={series} />} cursor={CURSOR} />
        {series.map(({ key, color }) => (
          <Line
            key={key}
            dataKey={key}
            stroke={color}
            strokeDasharray={key === "minimum" ? "4 4" : undefined}
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

type FutureRow = LongTermResult["bands"][number] & { label: string };

function FutureTooltip({ active, payload }: TooltipProps<FutureRow>) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className={chartStyles.tt}>
      <div className={chartStyles.ttLabel}>{row.label}</div>
      <Row name="Good markets" value={moneyTick(row.high)} />
      <Row name="Middle" value={moneyTick(row.middle)} color="var(--invest)" />
      <Row name="Poor markets" value={moneyTick(row.low)} />
    </div>
  );
}

export function FutureChart({ result, age }: { result: LongTermResult; age: number | null }) {
  const label = (year: number) => (age === null ? `Year ${year}` : `Age ${age + year}`);
  const rows: FutureRow[] = result.bands.map((band) => ({ ...band, label: label(band.year) }));
  return (
    <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 1, height: 1 }}>
      <ComposedChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border-subtle)" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={AXIS_TICK} minTickGap={48} />
        <YAxis
          tickLine={false}
          axisLine={false}
          tick={AXIS_TICK}
          tickFormatter={moneyTick}
          width={52}
        />
        <Tooltip content={<FutureTooltip />} cursor={CURSOR} />
        <Area
          dataKey={(row: FutureRow) => [row.low, row.high]}
          stroke="none"
          fill="var(--invest)"
          fillOpacity={0.14}
          isAnimationActive={false}
          activeDot={false}
        />
        {result.target > 0 ? (
          <ReferenceLine
            y={result.target}
            stroke="var(--text-3)"
            strokeDasharray="4 4"
            label={{
              value: "Work-optional amount",
              position: "insideTopLeft",
              fill: "var(--text-3)",
              fontSize: 12,
            }}
          />
        ) : null}
        <Line
          dataKey="middle"
          stroke="var(--invest)"
          strokeWidth={2}
          dot={false}
          isAnimationActive={false}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}
