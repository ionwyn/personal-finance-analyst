"use client";

import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";

import { BigNumber } from "@/components/shared/big-number";
import { formatMoney } from "@/lib/format";
import { SegmentedControl, Switch } from "@/components/ui";
import type {
  CategoryRow,
  DetailedRow,
  Period,
  SpendingInsightData,
} from "@/lib/spending/getSpendingInsight";

type SortKey = "amount" | "pct" | "delta";

type DeltaCell = { cls: "pos" | "neg" | "flat"; text: string };

function deltaCell(cur: number, prev: number): DeltaCell {
  if (prev === 0 && cur === 0) return { cls: "flat", text: "—" };
  const diff = cur - prev;
  if (Math.abs(diff) < 0.01) return { cls: "flat", text: "—" };
  return { cls: diff > 0 ? "neg" : "pos", text: formatMoney(diff, { sign: true }) };
}

function cleanSubName(parent: string, sub: string): string {
  const ps = parent.replace(/[&,]/g, "").trim();
  if (sub.toLowerCase().startsWith(ps.toLowerCase())) {
    return sub.slice(ps.length).trim() || sub;
  }
  return sub;
}

function BarStack({
  cur,
  prev,
  scale,
  color,
  showShadow,
  small,
}: {
  cur: number;
  prev: number;
  scale: number;
  color: string;
  showShadow: boolean;
  small?: boolean;
}) {
  const wrapClass = small ? "sub-bar-wrap" : "bar-wrap";
  const trackClass = small ? "sub-bar-track" : "bar-track";
  const curPct = scale > 0 ? Math.min(100, (cur / scale) * 100) : 0;
  const prevPct = scale > 0 ? Math.min(100, (prev / scale) * 100) : 0;
  const hasShadow = showShadow && prev > 0;

  return (
    <div className={wrapClass}>
      <div className={trackClass}>
        <div className="fill" style={{ width: `${curPct}%`, background: color }} />
      </div>
      {hasShadow ? (
        <div className={`${trackClass} shadow`}>
          <div className="fill" style={{ width: `${prevPct}%`, background: color }} />
        </div>
      ) : null}
    </div>
  );
}

export function SpendingInsightView({
  mtd,
  ytd,
}: {
  mtd: SpendingInsightData;
  ytd: SpendingInsightData;
}) {
  const [period, setPeriod] = useState<Period>("MTD");
  const [showShadow, setShowShadow] = useState(true);
  const [sortKey, setSortKey] = useState<SortKey>("amount");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const data = period === "MTD" ? mtd : ytd;

  const sortedCategories = useMemo(() => {
    const arr = [...data.categories];
    if (sortKey === "amount") arr.sort((a, b) => b.amount - a.amount);
    else if (sortKey === "pct") arr.sort((a, b) => b.pctOfIncome - a.pctOfIncome);
    else arr.sort((a, b) => Math.abs(b.amount - b.prevAmount) - Math.abs(a.amount - a.prevAmount));
    return arr;
  }, [data.categories, sortKey]);

  const barScale = useMemo(() => {
    let max = 0;
    for (const c of sortedCategories) {
      if (c.amount > max) max = c.amount;
      if (c.prevAmount > max) max = c.prevAmount;
    }
    return max;
  }, [sortedCategories]);

  const visibleSegs = useMemo(
    () => sortedCategories.filter((c) => c.amount > 0),
    [sortedCategories]
  );

  const totalDelta = data.totalSpending - data.prevTotalSpending;
  const pctOfIncome = data.totalIncome > 0 ? (data.totalSpending / data.totalIncome) * 100 : 0;

  const toggle = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Spending Insight</h1>
          <div className="page-sub">
            {data.periodLabel} so far, compared with the same days of {data.prevPeriodLabel}
          </div>
        </div>
        <div className="page-actions">
          <PeriodToggle period={period} onChange={setPeriod} />
        </div>
      </div>

      <div className="kpi-grid">
        <div className="kpi">
          <div className="kpi-label">
            <span className="dot" style={{ background: "var(--spend)" }} />
            Total spent
          </div>
          <BigNumber value={data.totalSpending} />
          <div className="kpi-meta">
            <span>{data.periodLabel}</span>
          </div>
        </div>

        <div className="kpi">
          <div className="kpi-label">
            <span
              className="dot"
              style={{ background: totalDelta > 0 ? "var(--neg)" : "var(--pos)" }}
            />
            {totalDelta > 0 ? "More" : "Less"} than last {period === "MTD" ? "month" : "year"}
          </div>
          <BigNumber value={Math.abs(totalDelta)} />
          <div className="kpi-meta">
            <span>{formatMoney(data.prevTotalSpending)} by the same day</span>
          </div>
        </div>

        <div className="kpi">
          <div className="kpi-label">
            <span className="dot" style={{ background: "var(--accent)" }} />
            Share of income
          </div>
          <span className="kpi-value">
            {pctOfIncome.toFixed(1)}
            <span className="frac">%</span>
          </span>
          <div className="kpi-meta">
            <span>went to spending</span>
          </div>
        </div>

        <div className="kpi">
          <div className="kpi-label">
            <span className="dot" style={{ background: "var(--pos)" }} />
            Income received
          </div>
          <BigNumber value={data.totalIncome} />
          <div className="kpi-meta">
            <span>{formatMoney(data.prevTotalIncome)} by the same day</span>
          </div>
        </div>
      </div>

      <div className="panel" style={{ marginTop: 16 }}>
        <div className="cat-toolbar">
          <span className="panel-title">Categories</span>
          <span className="panel-meta">{data.categories.length}</span>
          <span className="spacer" />
          <Switch isSelected={showShadow} onChange={setShowShadow}>
            Compare
          </Switch>
          <SegmentedControl
            label="Sort categories"
            value={sortKey}
            onChange={setSortKey}
            options={[
              { value: "amount", label: "Largest", ariaLabel: "Largest first" },
              { value: "delta", label: "Changed", ariaLabel: "Most changed first" },
            ]}
          />
        </div>

        {data.totalSpending > 0 ? (
          <div className="spend-mix" aria-hidden="true">
            {visibleSegs.map((c) => (
              <i
                key={c.primaryRaw || c.primary}
                style={{
                  width: `${(c.amount / data.totalSpending) * 100}%`,
                  background: c.color,
                }}
                title={c.primary}
              />
            ))}
          </div>
        ) : null}

        {sortedCategories.length === 0 ? (
          <div style={{ padding: 18, color: "var(--text-3)", fontSize: 12 }}>
            No spending recorded yet for this period.
          </div>
        ) : (
          sortedCategories.map((cat) => {
            const key = cat.primaryRaw || cat.primary;
            return (
              <CategoryRowItem
                key={key}
                cat={cat}
                total={data.totalSpending}
                scale={barScale}
                showShadow={showShadow}
                expanded={expanded.has(key)}
                onToggle={() => toggle(key)}
              />
            );
          })
        )}
      </div>

      <div className="si-caveat">
        Percentages are shares of what you spent. Moving money between your accounts, paying off a
        card and saving don&rsquo;t count as spending.
      </div>
    </>
  );
}

function CategoryRowItem({
  cat,
  total,
  scale,
  showShadow,
  expanded,
  onToggle,
}: {
  cat: CategoryRow;
  /** Everything spent in the period. */
  total: number;
  scale: number;
  showShadow: boolean;
  expanded: boolean;
  onToggle: () => void;
}) {
  const share = total > 0 ? (cat.amount / total) * 100 : 0;
  const delta = deltaCell(cat.amount, cat.prevAmount);
  const hasSubs = cat.detailed.length > 0;

  const subScale = useMemo(() => {
    let max = 0;
    for (const d of cat.detailed) {
      if (d.amount > max) max = d.amount;
      if (d.prevAmount > max) max = d.prevAmount;
    }
    return max;
  }, [cat.detailed]);

  return (
    <>
      <div
        className={`cat-row ${expanded ? "expanded " : ""}${hasSubs ? "" : "no-sub"}`}
        onClick={() => {
          if (hasSubs) onToggle();
        }}
        role={hasSubs ? "button" : undefined}
        tabIndex={hasSubs ? 0 : undefined}
        aria-expanded={hasSubs ? expanded : undefined}
        onKeyDown={(e) => {
          if (hasSubs && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            onToggle();
          }
        }}
      >
        <span className="chev">
          <ChevronRight size={11} />
        </span>
        <i className="dot" style={{ background: cat.color }} />
        <span className="nm">{cat.primary}</span>
        <span className="pct">{share.toFixed(1)}%</span>
        <span className="amt">{formatMoney(cat.amount)}</span>
        <span className={`delta ${delta.cls}`}>{delta.text}</span>
        <BarStack
          cur={cat.amount}
          prev={cat.prevAmount}
          scale={scale}
          color={cat.color}
          showShadow={showShadow}
        />
      </div>
      {expanded && hasSubs ? (
        <div className="subcat-list">
          {cat.detailed.map((d) => (
            <SubcatRow
              key={d.detailedRaw || d.name}
              parent={cat.primary}
              color={cat.color}
              detail={d}
              total={total}
              scale={subScale}
              showShadow={showShadow}
            />
          ))}
        </div>
      ) : null}
    </>
  );
}

function SubcatRow({
  parent,
  color,
  detail,
  total,
  scale,
  showShadow,
}: {
  parent: string;
  color: string;
  detail: DetailedRow;
  total: number;
  scale: number;
  showShadow: boolean;
}) {
  const subDelta = deltaCell(detail.amount, detail.prevAmount);
  const share = total > 0 ? (detail.amount / total) * 100 : 0;
  return (
    <div className="subcat-row no-txs">
      <span className="stub-chev" />
      <i className="dot" style={{ background: color }} />
      <span className="nm">{cleanSubName(parent, detail.name)}</span>
      <span className="pct">{share.toFixed(1)}%</span>
      <span className="amt">{formatMoney(detail.amount)}</span>
      <span className={`delta ${subDelta.cls}`}>{subDelta.text}</span>
      <BarStack
        cur={detail.amount}
        prev={detail.prevAmount}
        scale={scale}
        color={color}
        showShadow={showShadow}
        small
      />
    </div>
  );
}

function PeriodToggle({ period, onChange }: { period: Period; onChange: (p: Period) => void }) {
  return (
    <SegmentedControl
      label="Period"
      variant="accent"
      size="md"
      block
      value={period}
      onChange={onChange}
      options={[
        { value: "MTD", label: "This month" },
        { value: "YTD", label: "This year" },
      ]}
    />
  );
}
