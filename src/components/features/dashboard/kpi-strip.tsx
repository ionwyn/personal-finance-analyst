import type { Route } from "next";
import Link from "next/link";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Suspense, type ReactNode } from "react";

import { BigNumber } from "@/components/shared/big-number";
import { KpiSkeleton } from "@/components/shared/skeleton";
import { Sparkline } from "@/components/shared/sparkline";
import { When } from "@/components/shared/when";
import { formatCompactMoney } from "@/lib/format";
import { transactionsHref } from "@/lib/transactions-href";

import type { DashboardParts } from "./types";

export function DashboardKpiStrip({
  parts: { labels, netWorth, spending },
}: {
  parts: DashboardParts;
}) {
  const thisMonth = { from: labels.since.mtd, to: labels.today };
  return (
    <div className="kpi-grid" data-widget="dashboard.kpis">
      <Suspense fallback={<KpiSkeleton />}>
        <When ready={netWorth}>
          {(money) => (
            <KpiCell
              label="Net worth"
              href="/app/accounts"
              dot="var(--accent)"
              value={<BigNumber value={money.currentBalance} />}
              delta={money.delta}
              spark={money.spark}
              sparkColor="var(--accent)"
              subline={`cash ${formatCompactMoney(money.cashBalance)} · inv ${formatCompactMoney(money.investmentBalance)}`}
            />
          )}
        </When>
      </Suspense>
      <Suspense
        fallback={
          <>
            <KpiSkeleton />
            <KpiSkeleton />
            <KpiSkeleton />
          </>
        }
      >
        <When ready={spending}>
          {(month) => (
            <>
              <KpiCell
                label={`Income · ${labels.currentMonthLabel}`}
                href={transactionsHref({ ...thisMonth, bucket: "income" })}
                dot="var(--pos)"
                value={<BigNumber value={month.monthlyIncome} />}
                delta={month.deltas.income}
                spark={month.sparks.income}
                sparkColor="var(--pos)"
                subline={`vs ${labels.comparedWithLabel}`}
              />
              <KpiCell
                label={`Spend · ${labels.currentMonthLabel}`}
                href={transactionsHref({ ...thisMonth, bucket: "spending" })}
                dot="var(--spend)"
                value={<BigNumber value={month.monthlySpend} />}
                delta={month.deltas.spend}
                spark={month.sparks.spend}
                sparkColor="var(--spend)"
                subline={`vs ${labels.comparedWithLabel}`}
                deltaInvert
              />
              <KpiCell
                label="Net cashflow"
                href={transactionsHref(thisMonth)}
                dot="var(--info)"
                value={<BigNumber value={month.netCashflow} signed />}
                delta={month.deltas.cashflow}
                spark={month.sparks.cashflow}
                sparkColor="var(--info)"
                subline={`vs ${labels.comparedWithLabel}`}
              />
            </>
          )}
        </When>
      </Suspense>
    </div>
  );
}

function KpiCell({
  label,
  href,
  dot,
  value,
  delta,
  spark,
  sparkColor,
  deltaInvert = false,
  subline,
}: {
  label: string;
  /** What the figure is made of. */
  href: Route;
  dot: string;
  value: ReactNode;
  delta: number | null;
  spark: number[];
  sparkColor: string;
  deltaInvert?: boolean;
  subline: string;
}) {
  const deltaIsPositive = delta == null ? null : delta >= 0;
  const isGood = deltaIsPositive == null ? null : deltaInvert ? !deltaIsPositive : deltaIsPositive;
  return (
    <Link className="kpi" href={href}>
      <div className="kpi-label">
        <i className="dot" style={{ background: dot }} />
        {label}
      </div>
      {value}
      <div className="kpi-meta">
        {delta != null ? (
          <span className={`delta ${isGood ? "pos" : "neg"}`}>
            {deltaIsPositive ? <ArrowUp size={10} /> : <ArrowDown size={10} />}
            {Math.abs(delta).toFixed(1)}%
          </span>
        ) : (
          <span className="delta" style={{ color: "var(--text-4)" }}>
            —
          </span>
        )}
        <span>{subline}</span>
      </div>
      {spark.length > 1 ? (
        <div className="kpi-spark">
          <Sparkline data={spark} color={sparkColor} fill />
        </div>
      ) : null}
    </Link>
  );
}
