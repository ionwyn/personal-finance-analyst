import { Suspense, type ReactNode } from "react";

import { CategorySpendPanel } from "@/components/features/dashboard/category-spend-panel";
import { OfflineSnapshotWriter } from "@/components/pwa/offline-snapshot-writer";
import styles from "./dashboard-view.module.scss";
import { CashflowPanel, NetWorthPanel } from "@/components/features/dashboard/chart-panels";
import {
  CashflowSkeleton,
  CategoriesSkeleton,
  InsightsSkeleton,
  InvestmentsSkeleton,
  NetWorthSkeleton,
  RecentTransactionsSkeleton,
} from "@/components/features/dashboard/dashboard-skeletons";
import { InsightsPanel } from "@/components/features/dashboard/insights-panel";
import { DashboardKpiStrip } from "@/components/features/dashboard/kpi-strip";
import { LinkedItemsPanel } from "@/components/features/dashboard/linked-items-panel";
import { RecentTransactionsPanel } from "@/components/features/dashboard/recent-transactions-panel";
import type {
  DashboardData,
  DashboardMode,
  DashboardParts,
} from "@/components/features/dashboard/types";
import { InvestmentsCard } from "@/components/features/dashboard/investments-card";
import { SupplyChainRiskPanel } from "@/components/features/dashboard/supply-chain-risk-panel";
import { PlaidLinkButton } from "@/components/actions/plaid-link-button";
import { When } from "@/components/shared/when";
import { PageHeader } from "@/components/ui";
import { SyncAllButton } from "@/components/actions/sync-all-button";
import { formatRelativeTime, plural } from "@/lib/format";

/** Every panel waits only for its own numbers, so a slow brokerage doesn't hold up the rest. */
export function DashboardView({
  parts,
  all,
  mode,
  hasSupplyChain,
  setup,
  feed,
}: {
  /** Null when the workspace doesn't exist yet. */
  parts: DashboardParts | null;
  /** The same numbers in one go, for the offline copy. */
  all: Promise<DashboardData>;
  mode: DashboardMode;
  /** Whether the supply-chain service is set up, which takes a key. */
  hasSupplyChain: boolean;
  /** The setup guide, while there's something left to set up. */
  setup?: ReactNode;
  /** The "For you" list, streamed in by the page. */
  feed?: ReactNode;
}) {
  const isDemo = mode === "demo";
  const lastSyncAt = parts?.plaidItems
    .map((p) => p.lastSyncAt)
    .filter((s): s is string => Boolean(s))
    .sort()
    .pop();

  const subLine = [
    isDemo ? "Sample data" : null,
    parts?.plaidItems.length ? plural(parts.plaidItems.length, "bank") : null,
    parts?.accountCount ? plural(parts.accountCount, "account") : null,
    lastSyncAt ? `updated ${formatRelativeTime(lastSyncAt)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  if (!parts?.accountCount) {
    return (
      <>
        <PageHeader
          title={setup ? "Welcome" : "Overview"}
          subtitle={subLine}
          actions={!isDemo && !setup ? <PlaidLinkButton /> : null}
        />
        {setup ?? (
          <section className="empty-state">
            <h2>{isDemo ? "The demo is being set up" : "Link your first account"}</h2>
            <p>
              {isDemo
                ? "Its sample data is rebuilt every day. Try again in a few minutes."
                : "Your balances, spending and bills show up here once a bank is linked. The app can only read them."}
            </p>
            {!isDemo ? <PlaidLinkButton /> : null}
          </section>
        )}
      </>
    );
  }

  return (
    <>
      <Suspense fallback={null}>
        <When ready={all}>{(data) => <OfflineSnapshotWriter kind="dashboard" data={data} />}</When>
      </Suspense>
      <PageHeader
        title="Overview"
        subtitle={subLine}
        actions={
          <>
            {!isDemo ? (
              <SyncAllButton items={parts.plaidItems} hasSnaptrade={parts.hasBrokerage} />
            ) : null}
            {!isDemo ? <PlaidLinkButton /> : null}
          </>
        }
      />

      {setup}
      <DashboardKpiStrip parts={parts} />

      {feed}

      <div className={styles.dashGrid}>
        <div className={styles.col}>
          <Suspense fallback={<CashflowSkeleton />}>
            <When ready={parts.spending}>
              {(spending) => <CashflowPanel months={spending.monthlyCashflow} />}
            </When>
          </Suspense>
          <Suspense fallback={<NetWorthSkeleton />}>
            <When ready={parts.netWorth}>{(netWorth) => <NetWorthPanel data={netWorth} />}</When>
          </Suspense>
          <Suspense fallback={<RecentTransactionsSkeleton />}>
            <When ready={parts.spending}>
              {(spending) => <RecentTransactionsPanel transactions={spending.recentTransactions} />}
            </When>
          </Suspense>
        </div>

        <div className={styles.col}>
          {parts.hasPositions ? (
            <Suspense fallback={<InvestmentsSkeleton />}>
              <When ready={parts.investments}>
                {(investments) =>
                  investments.summary.positionCount > 0 ? (
                    <>
                      <InvestmentsCard data={investments} />
                      {hasSupplyChain ? <SupplyChainRiskPanel /> : null}
                    </>
                  ) : null
                }
              </When>
            </Suspense>
          ) : null}
          <Suspense
            fallback={
              <>
                <CategoriesSkeleton />
                <InsightsSkeleton />
              </>
            }
          >
            <When ready={parts.spending}>
              {(spending) => (
                <>
                  <CategorySpendPanel
                    categories={{
                      "7d": spending.categorySpend7d,
                      "30d": spending.categorySpend30d,
                      mtd: spending.categorySpendMTD,
                    }}
                    spentIn={spending.spentIn}
                    since={parts.labels.since}
                    today={parts.labels.today}
                  />
                  <InsightsPanel
                    insights={spending.insights}
                    month={parts.labels.currentMonthLabel}
                  />
                </>
              )}
            </When>
          </Suspense>
          {!isDemo ? <LinkedItemsPanel items={parts.plaidItems} /> : null}
        </div>
      </div>

      <div className="foot-note">
        {isDemo ? (
          <span>Made-up accounts and transactions</span>
        ) : (
          <Suspense fallback={<span>&nbsp;</span>}>
            <When ready={parts.spending}>
              {(spending) => (
                <span>{spending.transactionCount} transactions in the last 6 months</span>
              )}
            </When>
          </Suspense>
        )}
      </div>
    </>
  );
}
