import styles from "@/components/features/settings/settings.module.scss";
import { SETTINGS_SECTIONS } from "@/components/features/settings/sections";
import { SkeletonLine, SkeletonPanel, SkeletonText } from "@/components/shared/skeleton";

export default function Loading() {
  return (
    <div className={styles.shell} aria-busy="true">
      <div className={styles.rail}>
        <div className={styles.railHead}>
          <h1 className={styles.railTitle}>Settings</h1>
        </div>
        <div className={styles.railNav}>
          {SETTINGS_SECTIONS.map((section) => (
            <div key={section.id} className={styles.railItem}>
              <span className={styles.railNum}>{section.num}</span>
              <span className={styles.railLabel}>{section.label}</span>
            </div>
          ))}
        </div>
      </div>
      <div className={styles.pane}>
        <div className={styles.sectionHead}>
          <div>
            <SkeletonLine width={160} height={18} />
            <SkeletonLine width={280} height={11} style={{ marginTop: 10 }} />
          </div>
        </div>
        <SkeletonPanel>
          <SkeletonText lines={5} gap={18} />
        </SkeletonPanel>
        <SkeletonPanel>
          <SkeletonText lines={4} gap={18} />
        </SkeletonPanel>
      </div>
    </div>
  );
}
