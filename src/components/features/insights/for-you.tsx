import { getInsights } from "@/lib/insights/getInsights";
import { logger } from "@/lib/logger";
import { inVisitorZone } from "@/lib/visitor-zone";

import { ForYouList } from "./for-you-list";
import styles from "./for-you.module.scss";

/** Streams in after the dashboard, so a slow rule never holds up the page. */
export async function ForYou({ tenantId, canDismiss }: { tenantId: string; canDismiss: boolean }) {
  const insights = await inVisitorZone(() => getInsights(tenantId)).catch((error: unknown) => {
    // A nice-to-have: log it and leave the dashboard alone.
    logger.error({ err: error }, "insights failed");
    return [];
  });
  return <ForYouList insights={insights} canDismiss={canDismiss} />;
}

export function ForYouFallback() {
  return <div className={styles.fallback} aria-hidden="true" />;
}
