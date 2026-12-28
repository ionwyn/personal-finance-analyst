import { BalanceChart, CashflowChart } from "@/components/shared/lazy-charts";
import { OnScroll } from "@/components/shared/on-scroll";
import { EmptyPanelMessage } from "@/components/ui";
import { formatMoney } from "@/lib/format";

import chartStyles from "@/components/shared/charts.module.scss";
import type { DashboardNetWorth, DashboardSpending } from "./types";

export function CashflowPanel({ months }: { months: DashboardSpending["monthlyCashflow"] }) {
  return (
    <div className="panel" data-widget="dashboard.cashflow">
      <div className="panel-head">
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div className="panel-title">Cashflow · 6M</div>
          <div className={chartStyles.chartLegend}>
            <span className={chartStyles.lgItem}>
              <i className={chartStyles.lgSw} style={{ background: "var(--pos)" }} />
              Income
            </span>
            <span className={chartStyles.lgItem}>
              <i className={chartStyles.lgSw} style={{ background: "var(--neg)" }} />
              Spending
            </span>
          </div>
        </div>
        <div className="panel-meta">{monthRangeLabel(months)}</div>
      </div>
      <div className="panel-body" style={{ height: 240 }}>
        <OnScroll>
          <CashflowChart data={months} />
        </OnScroll>
      </div>
    </div>
  );
}

export function NetWorthPanel({ data }: { data: DashboardNetWorth }) {
  return (
    <div className="panel" data-widget="dashboard.net-worth">
      <div className="panel-head">
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div className="panel-title">Net worth · 6M</div>
          {data.investmentsHeldFlat ? (
            <span
              className={chartStyles.chartAnno}
              title="There's no investment history for these dates yet, so today's value is used for all of them."
            >
              <i className={chartStyles.annoDot} />
              Investments shown at today&rsquo;s value
            </span>
          ) : null}
        </div>
        <div className="panel-meta">{netWorthChange(data.balanceHistory)}</div>
      </div>
      <div className="panel-body" style={{ height: 200 }}>
        {data.balanceHistory.length ? (
          <OnScroll>
            <BalanceChart data={data.balanceHistory} />
          </OnScroll>
        ) : (
          <EmptyPanelMessage text="No balance snapshots yet" />
        )}
      </div>
    </div>
  );
}

function monthRangeLabel(months: { month: string }[]) {
  if (!months.length) return "";
  return `${months[0].month.toUpperCase()} — ${months[months.length - 1].month.toUpperCase()}`;
}

function netWorthChange(balanceHistory: { balance: number }[]) {
  if (balanceHistory.length < 2) return "";
  const first = balanceHistory[0].balance;
  const last = balanceHistory[balanceHistory.length - 1].balance;
  const diff = last - first;
  const pct = first ? (diff / Math.abs(first)) * 100 : 0;
  const sign = diff >= 0 ? "+" : "−";
  return `${sign}${formatMoney(Math.abs(diff))} (${sign}${Math.abs(pct).toFixed(1)}%)`;
}
