import styles from "@/components/features/plan/plan.module.scss";
import {
  KpiStripSkeleton,
  PageHeaderSkeleton,
  SkeletonChartPanel,
  SkeletonPanel,
  SkeletonText,
} from "@/components/shared/skeleton";

export default function Loading() {
  return (
    <>
      <PageHeaderSkeleton title="Planning" />
      <SkeletonPanel>
        <SkeletonText lines={3} gap={16} />
      </SkeletonPanel>
      <div className={styles.kpis}>
        <KpiStripSkeleton />
      </div>
      <SkeletonChartPanel variant="area" height={308} />
    </>
  );
}
