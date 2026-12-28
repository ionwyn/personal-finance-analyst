import styles from "@/components/features/budgets/budgets.module.scss";
import { PageHeaderSkeleton, SkeletonPanel, SkeletonText } from "@/components/shared/skeleton";

export default function Loading() {
  return (
    <>
      <PageHeaderSkeleton title="Budgets & Goals" />
      <div className={styles.grid2}>
        {["caps", "goals"].map((panel) => (
          <SkeletonPanel key={panel}>
            <SkeletonText lines={9} gap={22} />
          </SkeletonPanel>
        ))}
      </div>
    </>
  );
}
