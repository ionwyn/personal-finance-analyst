import type { ReactNode } from "react";

import { CategorySpendPanel } from "@/components/features/dashboard/category-spend-panel";
import { OfflineSnapshotWriter } from "@/components/pwa/offline-snapshot-writer";
import styles from "./dashboard-view.module.scss";
import { CashflowPanel, NetWorthPanel } from "@/components/features/dashboard/chart-panels";
import { InsightsPanel } from "@/components/features/dashboard/insights-panel";
import { DashboardKpiStrip } from "@/components/features/dashboard/kpi-strip";
import { LinkedItemsPanel } from "@/components/features/dashboard/linked-items-panel";
import { RecentTransactionsPanel } from "@/components/features/dashboard/recent-transactions-panel";
import type { DashboardData, DashboardMode } from "@/components/features/dashboard/types";
import { InvestmentsCard } from "@/components/features/dashboard/investments-card";
import { SupplyChainRiskPanel } from "@/components/features/dashboard/supply-chain-risk-panel";
import { PlaidLinkButton } from "@/components/actions/plaid-link-button";
import { PageHeader } from "@/components/ui";
import { SyncAllButton } from "@/components/actions/sync-all-button";
import { formatRelativeTime, plural } from "@/lib/format";

export function DashboardView({
  data,
  mode,
  setup,
  feed,
}: {
  data: DashboardData;
  mode: DashboardMode;
  /** The setup guide, while there's something left to set up. */
  setup?: ReactNode;
  /** The "For you" list, streamed in by the page. */
  feed?: ReactNode;
}) {
  const isDemo = mode === "demo";
  const totals = data.totals;
  const lastSyncAt = data.plaidItems
    .map((p) => p.lastSyncAt)
    .filter((s): s is string => Boolean(s))
    .sort()
    .pop();

  const subLine = [
    isDemo ? "SAMPLE DATA" : null,
    data.plaidItems.length ? plural(data.plaidItems.length, "BANK") : null,
    totals.accountCount ? plural(totals.accountCount, "ACCOUNT") : null,
    lastSyncAt ? `UPDATED ${formatRelativeTime(lastSyncAt).toUpperCase()}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  if (!data.hasTenant || totals.accountCount === 0) {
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
      <OfflineSnapshotWriter kind="dashboard" data={data} />
      <PageHeader
        title="Overview"
        subtitle={subLine}
        actions={
          <>
            {!isDemo ? (
              <SyncAllButton
                items={data.plaidItems}
                hasSnaptrade={data.investments.summary.connectionCount > 0}
              />
            ) : null}
            {!isDemo ? <PlaidLinkButton /> : null}
          </>
        }
      />

      {setup}
      <DashboardKpiStrip data={data} />

      {feed}

      <div className={styles.dashGrid}>
        <div className={styles.col}>
          <CashflowPanel data={data} />
          <NetWorthPanel data={data} />
          <RecentTransactionsPanel data={data} isDemo={isDemo} />
        </div>

        <div className={styles.col}>
          {data.investments.summary.positionCount > 0 ? (
            <InvestmentsCard data={data.investments} />
          ) : null}
          {!isDemo && data.investments.summary.positionCount > 0 ? <SupplyChainRiskPanel /> : null}
          <CategorySpendPanel
            spend7d={data.categorySpend7d}
            spend30d={data.categorySpend30d}
            spendMTD={data.categorySpendMTD}
          />
          <InsightsPanel data={data} />
          {!isDemo ? <LinkedItemsPanel data={data} /> : null}
        </div>
      </div>

      <div className="foot-note">
        <span>
          {isDemo
            ? "Made-up accounts and transactions"
            : `${totals.transactionCount} transactions in the last 6 months`}
        </span>
      </div>
    </>
  );
}
