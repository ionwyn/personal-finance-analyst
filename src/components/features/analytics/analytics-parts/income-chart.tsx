"use client";

import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { formatMoney } from "@/lib/format";

export type IncomeChartPoint = {
  label: string;
  amount: number;
};

function IncomeTip({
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
          <i className="tt-sw" style={{ background: "var(--pos)" }} />
          Income
        </span>
        <span className="v">{formatMoney(payload[0].value, { digits: 0 })}</span>
      </div>
    </div>
  );
}

export function IncomeChart({ data }: { data: IncomeChartPoint[] }) {
  return (
    <div style={{ width: "100%", height: 120 }}>
      <ResponsiveContainer initialDimension={{ width: 1, height: 1 }}>
        <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -22 }}>
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 12, fill: "var(--text-3)" }}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={48}
            tick={{ fontSize: 12, fill: "var(--text-3)" }}
            tickFormatter={(v: number) => formatMoney(v, { digits: 0 })}
          />
          <Tooltip content={<IncomeTip />} cursor={{ fill: "var(--hover)" }} />
          <Bar dataKey="amount" fill="var(--pos)" radius={[4, 4, 0, 0]} maxBarSize={20} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
