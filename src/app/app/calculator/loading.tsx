import styles from "@/components/features/calculator/calculator.module.scss";
import {
  PageHeaderSkeleton,
  SkeletonLine,
  SkeletonPanel,
  SkeletonText,
} from "@/components/shared/skeleton";

export default function Loading() {
  return (
    <>
      <PageHeaderSkeleton title="Financial calculator" />
      <div className={styles.layout} aria-busy="true">
        <div className={styles.variables}>
          <SkeletonText lines={14} gap={24} />
        </div>
        <div className={styles.workspace}>
          <SkeletonPanel bodyStyle={{ height: 208 }} />
          <div className={styles.result}>
            <SkeletonLine width={60} />
            <SkeletonLine width={180} height={36} />
          </div>
          <SkeletonPanel bodyStyle={{ height: 104 }} />
        </div>
        <div className={styles.saved}>
          <SkeletonText lines={3} gap={16} />
        </div>
      </div>
    </>
  );
}
