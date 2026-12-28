import styles from "@/components/features/assistant/assistant-view.module.scss";
import { PageHeaderSkeleton } from "@/components/shared/skeleton";

export default function Loading() {
  return (
    <div className={styles.wrap} aria-busy="true">
      <PageHeaderSkeleton title="Assistant" actions={false} />
      <div className={styles.chat} />
    </div>
  );
}
