import { CategoryIcon } from "@/components/shared/category-icon";
import { formatMoney } from "@/lib/format";
import type { SpendingBreakdownRow } from "@/lib/cycles/getSpendingBreakdown";

import styles from "./cycles.module.scss";

const width = (pct: number) => `${Math.max(0, Math.min(100, pct))}%`;

/** What went to one category in this pay cycle, with the last one as a shadow behind it. */
export function CategoryBar({ row }: { row: SpendingBreakdownRow }) {
  return (
    <div className={styles.categoryBar}>
      <CategoryIcon category={row.categoryPrimary} />
      <span className={styles.categoryName}>{row.category}</span>
      <span>{formatMoney(row.amount)}</span>
      <span className={styles.categoryDelta} data-up={(row.delta ?? 0) > 0}>
        {row.delta === null ? null : formatMoney(row.delta, { sign: true })}
      </span>
      <span className={styles.categoryTrack} aria-hidden="true">
        <i style={{ width: width(row.prevPct), background: row.color }} data-before />
        <i style={{ width: width(row.pct), background: row.color }} />
      </span>
    </div>
  );
}
