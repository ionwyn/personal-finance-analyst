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

/** Net worth leads. The three figures after it are this month's. */
export function DashboardKpiStrip({
  parts: { labels, netWorth, spending },
}: {
  parts: DashboardParts;
}) {
  const thisMonth = { from: labels.since.mtd, to: labels.today };
  const comparedWith = `vs ${labels.comparedWithLabel}`;
  return (
    <div className="kpi-grid kpi-grid--led" data-widget="dashboard.kpis">
      <Suspense fallback={<KpiSkeleton />}>
        <When ready={netWorth}>
          {(money) => (
            <KpiCell
              label="Net worth"
              href="/app/accounts"
              value={<BigNumber value={money.currentBalance} />}
              delta={money.delta}
              subline={`${formatCompactMoney(money.cashBalance)} cash, ${formatCompactMoney(money.investmentBalance)} invested`}
            >
              {money.spark.length > 1 ? <NetWorthLine values={money.spark} /> : null}
            </KpiCell>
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
                label={`Income in ${labels.currentMonthLabel}`}
                href={transactionsHref({ ...thisMonth, bucket: "income" })}
                value={<BigNumber value={month.monthlyIncome} />}
                delta={month.deltas.income}
                subline={comparedWith}
              />
              <KpiCell
                label={`Spent in ${labels.currentMonthLabel}`}
                href={transactionsHref({ ...thisMonth, bucket: "spending" })}
                value={<BigNumber value={month.monthlySpend} />}
                delta={month.deltas.spend}
                subline={comparedWith}
                deltaInvert
              />
              <KpiCell
                label="Left over"
                href={transactionsHref(thisMonth)}
                value={<BigNumber value={month.netCashflow} />}
                delta={month.deltas.cashflow}
                subline={comparedWith}
              />
            </>
          )}
        </When>
      </Suspense>
    </div>
  );
}

/** The last six months, ending in today's bar: the last bar of the logo. */
function NetWorthLine({ values }: { values: number[] }) {
  const low = Math.min(...values);
  const range = Math.max(...values) - low || 1;
  const height = 12 + ((values[values.length - 1] - low) / range) * 88;
  return (
    <span className="kpi-line" aria-hidden="true">
      <Sparkline data={values} color="var(--text-2)" floor={12} />
      <i style={{ height: `${height}%` }} />
    </span>
  );
}

function KpiCell({
  label,
  href,
  value,
  delta,
  deltaInvert = false,
  subline,
  children,
}: {
  label: string;
  /** What the figure is made of. */
  href: Route;
  value: ReactNode;
  delta: number | null;
  deltaInvert?: boolean;
  subline: string;
  children?: ReactNode;
}) {
  const isUp = delta != null && delta >= 0;
  const isGood = deltaInvert ? !isUp : isUp;
  return (
    <Link className="kpi" href={href}>
      <div className="kpi-label">{label}</div>
      {value}
      <div className="kpi-meta">
        {delta != null ? (
          <span className={`delta ${isGood ? "pos" : "neg"}`}>
            {isUp ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
            {Math.abs(delta).toFixed(1)}%
          </span>
        ) : null}
        <span>{subline}</span>
      </div>
      {children}
    </Link>
  );
}
