"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { formatMoney } from "@/lib/format";

import styles from "./charts.module.scss";

type CashflowDatum = { month: string; income: number; spending: number; net: number };
type BalanceDatum = { date: string; balance: number };

type RechartsTooltipProps = {
  active?: boolean;
  payload?: Array<{ value: number; dataKey?: string; payload?: Record<string, unknown> }>;
  label?: string | number;
};

function CashflowTooltip({ active, payload, label }: RechartsTooltipProps) {
  if (!active || !payload?.length) return null;
  const inc = payload.find((p) => p.dataKey === "income")?.value ?? 0;
  const sp = payload.find((p) => p.dataKey === "spending")?.value ?? 0;
  const net = inc - sp;
  return (
    <div className={styles.tt}>
      <div className={styles.ttLabel}>{label}</div>
      <div className={styles.ttRow}>
        <span className={styles.ttKey}>
          <i className={styles.ttSw} style={{ background: "var(--pos)" }} />
          Income
        </span>
        <span className={styles.ttVal}>{formatMoney(inc)}</span>
      </div>
      <div className={styles.ttRow}>
        <span className={styles.ttKey}>
          <i className={styles.ttSw} style={{ background: "var(--spend)" }} />
          Spending
        </span>
        <span className={styles.ttVal}>{formatMoney(sp)}</span>
      </div>
      <div className={styles.ttRow}>
        <span className={styles.ttKey}>Net</span>
        <span className={styles.ttVal} style={{ color: net >= 0 ? "var(--pos)" : "var(--neg)" }}>
          {formatMoney(net, { sign: true })}
        </span>
      </div>
    </div>
  );
}

function BalanceTooltip({ active, payload, label }: RechartsTooltipProps) {
  if (!active || !payload?.length) return null;
  return (
    <div className={styles.tt}>
      <div className={styles.ttLabel}>{label}</div>
      <div className={styles.ttRow}>
        <span className={styles.ttKey}>Net worth</span>
        <span className={styles.ttVal}>{formatMoney(payload[0].value)}</span>
      </div>
    </div>
  );
}

const AXIS_TICK = { fontSize: 12, fill: "var(--text-3)" } as const;

/** The current month is the last one, and has today's amber under it. */
function MonthTick({
  x = 0,
  y = 0,
  index,
  payload,
  last,
}: {
  x?: number;
  y?: number;
  index?: number;
  payload?: { value: string };
  last: number;
}) {
  const isNow = index === last;
  return (
    <g transform={`translate(${x} ${y})`}>
      <text
        y={10}
        textAnchor="middle"
        fontSize={12}
        fontWeight={isNow ? 600 : 400}
        fill={isNow ? "var(--text)" : "var(--text-3)"}
      >
        {payload?.value}
      </text>
      {isNow ? <rect x={-11} y={18} width={22} height={4} rx={2} fill="var(--accent)" /> : null}
    </g>
  );
}

export function CashflowChart({ data }: { data: CashflowDatum[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 1, height: 1 }}>
      <BarChart data={data} margin={{ top: 6, right: 6, bottom: 0, left: -8 }} barCategoryGap="22%">
        <CartesianGrid vertical={false} stroke="var(--border-subtle)" />
        <XAxis
          dataKey="month"
          tickLine={false}
          axisLine={false}
          height={34}
          interval={0}
          tick={<MonthTick last={data.length - 1} />}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          tickFormatter={(v: number) => "$" + (v / 1000).toFixed(0) + "k"}
          tick={AXIS_TICK}
          width={50}
        />
        <Tooltip content={<CashflowTooltip />} cursor={{ fill: "var(--surface-2)" }} />
        <Bar dataKey="income" fill="var(--pos)" radius={[4, 4, 0, 0]} />
        <Bar dataKey="spending" fill="var(--spend)" radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Room above and below the line, so that small changes show without filling the chart. */
const MARGIN = 2000;

export function BalanceChart({ data }: { data: BalanceDatum[] }) {
  const values = data.map((point) => point.balance);
  const low = Math.min(...values) - MARGIN;
  const today = data[data.length - 1];
  return (
    <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 1, height: 1 }}>
      <AreaChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: -8 }}>
        <CartesianGrid vertical={false} stroke="var(--border-subtle)" />
        <XAxis dataKey="date" tickLine={false} axisLine={false} tick={AXIS_TICK} />
        <YAxis
          tickLine={false}
          axisLine={false}
          tickFormatter={(v: number) => "$" + (v / 1000).toFixed(0) + "k"}
          tick={AXIS_TICK}
          width={50}
          domain={[low, Math.max(...values) + MARGIN]}
        />
        <Tooltip
          content={<BalanceTooltip />}
          cursor={{ stroke: "var(--border-strong)", strokeDasharray: "2 2" }}
        />
        <Area
          type="monotone"
          dataKey="balance"
          stroke="var(--text-2)"
          strokeWidth={2}
          fill="var(--text-3)"
          fillOpacity={0.1}
          dot={false}
          activeDot={{ r: 4, fill: "var(--text)", stroke: "var(--surface)", strokeWidth: 2 }}
        />
        {/* Today's bar, as in the logo. */}
        <ReferenceLine
          segment={[
            { x: today.date, y: low },
            { x: today.date, y: today.balance },
          ]}
          stroke="var(--accent)"
          strokeWidth={5}
          strokeLinecap="round"
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
