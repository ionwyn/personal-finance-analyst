import styles from "@/components/features/cycles/cycles.module.scss";
import {
  KpiStripSkeleton,
  PageHeaderSkeleton,
  SkeletonPanel,
  SkeletonTable,
} from "@/components/shared/skeleton";

export default function Loading() {
  return (
    <>
      <PageHeaderSkeleton title="Current cycle" />
      <KpiStripSkeleton />
      <div className={styles.panelGrid}>
        <div className={styles.panelCol}>
          <SkeletonPanel bodyClassName="flush">
            <SkeletonTable rows={4} cols={5} />
          </SkeletonPanel>
          <SkeletonPanel bodyClassName="flush">
            <SkeletonTable rows={5} cols={2} />
          </SkeletonPanel>
        </div>
        <div className={styles.panelCol}>
          <SkeletonPanel bodyClassName="flush">
            <SkeletonTable rows={6} cols={2} />
          </SkeletonPanel>
          <SkeletonPanel bodyClassName="flush">
            <SkeletonTable rows={4} cols={2} />
          </SkeletonPanel>
        </div>
      </div>
    </>
  );
}
