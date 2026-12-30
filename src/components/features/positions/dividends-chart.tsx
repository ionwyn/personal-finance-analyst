"use client";

import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

function DivTooltip({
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
          Per share
        </span>
        <span className="v">${payload[0].value.toFixed(4)}</span>
      </div>
    </div>
  );
}

export function DividendsChart({
  data,
}: {
  data: { label: string; amount: number; recent: boolean }[];
}) {
  return (
    <ResponsiveContainer initialDimension={{ width: 1, height: 1 }}>
      <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          interval={Math.max(0, Math.floor(data.length / 6) - 1)}
          tick={{ fontSize: 12, fill: "var(--text-3)" }}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          width="auto"
          tick={{ fontSize: 12, fill: "var(--text-3)" }}
          tickFormatter={(v: number) => "$" + v.toFixed(2)}
        />
        <Tooltip content={<DivTooltip />} cursor={{ fill: "var(--hover)" }} />
        <Bar dataKey="amount" radius={[4, 4, 0, 0]} maxBarSize={18}>
          {data.map((d, i) => (
            <Cell
              key={i}
              fill={d.recent ? "var(--pos)" : "color-mix(in srgb, var(--pos) 45%, var(--surface))"}
            />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
