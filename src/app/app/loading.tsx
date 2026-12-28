import {
  CashflowSkeleton,
  CategoriesSkeleton,
  InsightsSkeleton,
  InvestmentsSkeleton,
  NetWorthSkeleton,
  RecentTransactionsSkeleton,
} from "@/components/features/dashboard/dashboard-skeletons";
import styles from "@/components/features/dashboard/dashboard-view.module.scss";
import { KpiStripSkeleton, PageHeaderSkeleton } from "@/components/shared/skeleton";

// The dashboard's own. Next.js also falls back to it for any /app page without a loading.tsx,
// so give a new page one of its own, or people see the wrong page being drawn first.
export default function Loading() {
  return (
    <>
      <PageHeaderSkeleton title="Overview" />
      <KpiStripSkeleton />

      <div className={styles.dashGrid}>
        <div className={styles.col}>
          <CashflowSkeleton />
          <NetWorthSkeleton />
          <RecentTransactionsSkeleton />
        </div>
        <div className={styles.col}>
          <InvestmentsSkeleton />
          <CategoriesSkeleton />
          <InsightsSkeleton />
        </div>
      </div>
    </>
  );
}
