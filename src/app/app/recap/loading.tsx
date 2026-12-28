import styles from "@/components/features/recap/recap.module.scss";
import {
  KpiStripSkeleton,
  PageHeaderSkeleton,
  SkeletonPanel,
  SkeletonTable,
} from "@/components/shared/skeleton";

export default function Loading() {
  return (
    <>
      <PageHeaderSkeleton />
      <div className={styles.kpis}>
        <KpiStripSkeleton />
      </div>
      <div className={styles.split}>
        {/* The month, one square a day */}
        <SkeletonPanel bodyStyle={{ height: 380 }} />
        <div className={styles.stack}>
          <SkeletonPanel bodyClassName="flush">
            <SkeletonTable rows={5} cols={2} />
          </SkeletonPanel>
          <SkeletonPanel bodyClassName="flush">
            <SkeletonTable rows={5} cols={3} gridTemplate="1fr 70px 80px" />
          </SkeletonPanel>
        </div>
      </div>
    </>
  );
}
