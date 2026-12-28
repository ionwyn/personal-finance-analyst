"use client";

import Link from "next/link";
import { useState } from "react";

import { CategoryIcon } from "@/components/shared/category-icon";
import { formatMoney } from "@/lib/format";
import { formatCategoryName } from "@/lib/spending/category";
import { SegmentedControl } from "@/components/ui";
import type { CategorySpend } from "@/lib/analytics";
import { transactionsHref } from "@/lib/transactions-href";

import chartStyles from "@/components/shared/charts.module.scss";

type Period = "7d" | "30d" | "mtd";
type PerPeriod<T> = Record<Period, T>;

export function CategorySpendPanel({
  categories,
  spentIn,
  since,
  today,
}: {
  /** The largest ones. */
  categories: PerPeriod<CategorySpend[]>;
  /** Everything spent, also outside those. */
  spentIn: PerPeriod<number>;
  since: PerPeriod<string>;
  today: string;
}) {
  const [period, setPeriod] = useState<Period>("30d");

  const data = categories[period];
  const total = spentIn[period];
  const rest = total - data.reduce((s, c) => s + c.amount, 0);
  const spendingHref = (category?: string) =>
    transactionsHref({
      from: since[period],
      to: today,
      bucket: "spending",
      ...(category ? { category } : {}),
    });

  return (
    <div className="panel" data-widget="dashboard.categories">
      <div className="panel-head">
        <div className="panel-title">Spend by category</div>
        <SegmentedControl
          label="Spend period"
          value={period}
          onChange={setPeriod}
          options={[
            { value: "7d", label: "1W" },
            { value: "30d", label: "30D" },
            { value: "mtd", label: "MTD" },
          ]}
        />
      </div>
      {data.length ? (
        <>
          <p className={chartStyles.catTotal}>
            <strong>{formatMoney(total)}</strong> spent
          </p>
          <div className="spend-mix" aria-hidden="true">
            {data.map((c) => (
              <i key={c.category} style={{ width: `${c.pct}%`, background: c.color }} />
            ))}
            {rest >= 0.01 ? <i style={{ flex: 1 }} /> : null}
          </div>
          <div className={chartStyles.catList}>
            {data.map((c) => (
              <Link
                className={chartStyles.catItem}
                key={c.category}
                href={spendingHref(c.category)}
              >
                <CategoryIcon category={c.category} />
                <span className={chartStyles.catName}>{formatCategoryName(c.category)}</span>
                <span className={chartStyles.catPct}>{c.pct.toFixed(1)}%</span>
                <span className={chartStyles.catAmt}>{formatMoney(c.amount)}</span>
              </Link>
            ))}
            {rest >= 0.01 ? (
              <Link className={chartStyles.catItem} href={spendingHref()}>
                <span />
                <span className={chartStyles.catName}>Everything else</span>
                <span className={chartStyles.catPct}>{((rest / total) * 100).toFixed(1)}%</span>
                <span className={chartStyles.catAmt}>{formatMoney(rest)}</span>
              </Link>
            ) : null}
          </div>
        </>
      ) : (
        <div className="panel-body">
          <p style={{ color: "var(--text-3)", fontSize: 13 }}>No expense transactions yet.</p>
        </div>
      )}
    </div>
  );
}
