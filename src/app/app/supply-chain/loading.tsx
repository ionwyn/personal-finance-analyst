import styles from "@/components/features/supply-chain/splc.module.scss";
import { SkeletonLine, SkeletonPanel, SkeletonText } from "@/components/shared/skeleton";

// The heading and the tabs come from the layout, so this is only what goes under them.
export default function Loading() {
  return (
    <div className={styles.overview}>
      <SkeletonLine width="100%" height={36} />
      <div className={styles.overviewGrid}>
        {["exposure", "changes"].map((panel) => (
          <SkeletonPanel key={panel}>
            <SkeletonText lines={5} gap={16} />
          </SkeletonPanel>
        ))}
      </div>
    </div>
  );
}
