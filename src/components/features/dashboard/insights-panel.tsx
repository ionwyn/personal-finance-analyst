import { formatMoney } from "@/lib/format";

import type { DashboardSpending } from "./types";

export function InsightsPanel({
  insights,
  month,
}: {
  insights: DashboardSpending["insights"];
  month: string;
}) {
  return (
    <div className="panel" data-widget="dashboard.insights">
      <div className="panel-head">
        <div className="panel-title">Insights · {month}</div>
      </div>
      <div className="panel-body">
        <div className="insights-list">
          <div className="row">
            <span>Avg daily spend</span>
            <span>{formatMoney(insights.avgDailySpend)}</span>
          </div>
          <div className="row">
            <span>Largest expense</span>
            <span>
              {insights.largestExpense ? formatMoney(insights.largestExpense.amount) : "—"}
            </span>
          </div>
          <div className="row">
            <span>Subscriptions</span>
            <span>
              {insights.subscriptionsCount
                ? `${formatMoney(insights.subscriptionsTotal)} · ${insights.subscriptionsCount}`
                : "—"}
            </span>
          </div>
          <div className="row">
            <span>Savings rate, {month} so far</span>
            <span
              style={{
                color:
                  insights.savingsRate != null && insights.savingsRate > 0
                    ? "var(--pos)"
                    : insights.savingsRate != null && insights.savingsRate < 0
                      ? "var(--neg)"
                      : undefined,
              }}
            >
              {insights.savingsRate != null ? `${insights.savingsRate.toFixed(1)}%` : "—"}
            </span>
          </div>
          <div className="row">
            <span>Days remaining</span>
            <span>{insights.daysRemaining}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
