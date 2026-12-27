import { CategoryPicker } from "@/components/features/transactions/category-picker";
import {
  ExportCsvButton,
  TransactionsToolbar,
} from "@/components/features/transactions/transactions-toolbar";
import { OriginalAmount } from "@/components/shared/original-amount";
import Link from "next/link";

import { getTransactionsForTenant, TRANSACTIONS_PAGE_SIZE } from "@/lib/analytics";
import { addUtcDays, toISODate } from "@/lib/calendar/dates";
import { formatMoney, formatPlaidDate } from "@/lib/format";
import { getSessionTenant } from "@/lib/session";
import { formatCategoryName } from "@/lib/spending/category";
import { listCategories } from "@/lib/spending/recategorize";
import { visitorToday } from "@/lib/visitor-zone";

export const dynamic = "force-dynamic";

type Props = {
  searchParams: Promise<{
    q?: string;
    from?: string;
    to?: string;
    category?: string;
    account?: string;
    bucket?: string;
    pending?: string;
    amountMin?: string;
    amountMax?: string;
    page?: string;
  }>;
};

export default async function TransactionsPage({ searchParams }: Props) {
  const { tenantSlug: slug, tenantId, isDemo } = await getSessionTenant();
  const params = await searchParams;

  const today = await visitorToday();
  const defaultTo = toISODate(today);
  const defaultFrom = toISODate(addUtcDays(today, -29));

  const from = params.from ?? defaultFrom;
  const to = params.to ?? defaultTo;

  const [
    { rows: transactions, total: totalCount, page, pageCount, income, spend, excludedCount },
    ownCategories,
  ] = await Promise.all([
    getTransactionsForTenant({
      tenantSlug: slug,
      q: params.q,
      from,
      to,
      category: params.category,
      account: params.account,
      bucket: params.bucket,
      pending: params.pending,
      amountMin: params.amountMin,
      amountMax: params.amountMax,
      page: Number(params.page) || 1,
    }),
    !isDemo && tenantId ? listCategories(tenantId) : [],
  ]);
  const ownNames = ownCategories.map((category) => category.name);

  const net = income - spend;
  const firstRow = (page - 1) * TRANSACTIONS_PAGE_SIZE + 1;

  const categoryOptions = uniqueSorted(transactions.map((t) => t.category));
  const accountOptions = uniqueSorted(transactions.map((t) => t.account));
  const categoryColors: Record<string, string> = {};
  for (const t of transactions) {
    categoryColors[t.category] = t.categoryColor;
  }

  const subLine = [
    `${totalCount} ROWS`,
    excludedCount > 0 ? `${excludedCount} EXCLUDED` : null,
    rangeLabel(from, to),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <div className="page-header">
        <div>
          <div className="page-title">Transactions</div>
          <div className="page-sub">{subLine}</div>
        </div>
        <div className="page-actions">
          <ExportCsvButton from={from} to={to} />
        </div>
      </div>

      <div className="summary-bar">
        <div className="cell">
          <div className="lbl">Transactions</div>
          <div className="val">{totalCount.toLocaleString("en-CA")}</div>
        </div>
        <div className="cell">
          <div className="lbl">Income</div>
          <div className="val pos">+{formatMoney(income)}</div>
        </div>
        <div className="cell">
          <div className="lbl">Spending</div>
          <div className="val neg">−{formatMoney(spend)}</div>
        </div>
        <div className="cell">
          <div className="lbl">Net</div>
          <div className="val" style={{ color: net >= 0 ? "var(--pos)" : "var(--neg)" }}>
            {net >= 0 ? "+" : "−"}
            {formatMoney(Math.abs(net))}
          </div>
        </div>
      </div>

      <TransactionsToolbar
        initialQuery={params.q}
        initialFrom={from}
        initialTo={to}
        initialCategory={params.category}
        initialAccount={params.account}
        initialBucket={params.bucket}
        initialPending={params.pending}
        initialAmountMin={params.amountMin}
        initialAmountMax={params.amountMax}
        categoryOptions={categoryOptions}
        accountOptions={accountOptions}
        categoryColors={categoryColors}
      />

      <div className="panel">
        <div
          className="panel-body flush"
          style={{ maxHeight: "calc(100vh - 360px)", overflow: "auto" }}
        >
          <table className="table">
            <thead>
              <tr>
                <th style={{ width: 110 }}>Date</th>
                <th>Merchant</th>
                <th>Account</th>
                <th>Category</th>
                <th className="num" style={{ width: 130 }}>
                  Amount
                </th>
              </tr>
            </thead>
            <tbody>
              {transactions.map((t) => {
                const excluded =
                  t.bucket === "transfer" || t.bucket === "settlement" || t.bucket === "savings";
                return (
                  <tr key={t.id} style={excluded ? { opacity: 0.8 } : undefined}>
                    <td className="t-date">{formatPlaidDate(t.authorizedDate ?? t.date)}</td>
                    <td className="t-merchant">
                      {t.name}
                      {t.pending ? (
                        <span
                          style={{
                            marginLeft: 8,
                            fontSize: 12,
                            fontFamily: "var(--font-mono)",
                            color: "var(--text-4)",
                            textTransform: "uppercase",
                            letterSpacing: "0.06em",
                          }}
                        >
                          Pending
                        </span>
                      ) : null}
                      {excluded ? (
                        <span
                          style={{
                            marginLeft: 8,
                            fontSize: 12,
                            fontFamily: "var(--font-mono)",
                            color: "var(--text-4)",
                            textTransform: "uppercase",
                            letterSpacing: "0.06em",
                          }}
                          title="Not counted as spending or income"
                        >
                          {t.bucket === "settlement" ? "card payment" : t.bucket}
                        </span>
                      ) : null}
                    </td>
                    <td className="t-acct">{t.account}</td>
                    <td>
                      {!isDemo && t.canRecategorize ? (
                        <CategoryPicker row={t} own={ownNames} />
                      ) : (
                        <span className="chip">
                          <i className="sw" style={{ background: t.categoryColor }} />
                          {formatCategoryName(t.category)}
                        </span>
                      )}
                    </td>
                    <td
                      className="num"
                      style={{ color: t.amount < 0 ? "var(--pos)" : "var(--neg)" }}
                    >
                      {formatMoney(-t.amount, { sign: true })}
                      <OriginalAmount money={t.original} />
                    </td>
                  </tr>
                );
              })}
              {transactions.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    style={{
                      textAlign: "center",
                      padding: "40px",
                      color: "var(--text-4)",
                      fontFamily: "var(--font-mono)",
                      fontSize: 12,
                    }}
                  >
                    No transactions match these filters.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>

      <div className="foot-note">
        <span>
          {totalCount === 0
            ? "No transactions"
            : `${firstRow}–${firstRow + transactions.length - 1} of ${totalCount} · newest first`}
        </span>
        {pageCount > 1 ? (
          <nav aria-label="Transaction pages" style={{ display: "inline-flex", gap: 8 }}>
            <PageLink page={page - 1} disabled={page <= 1} params={params}>
              Newer
            </PageLink>
            <span>
              Page {page} of {pageCount}
            </span>
            <PageLink page={page + 1} disabled={page >= pageCount} params={params}>
              Older
            </PageLink>
          </nav>
        ) : null}
      </div>
    </>
  );
}

function PageLink({
  page,
  disabled,
  params,
  children,
}: {
  page: number;
  disabled: boolean;
  params: Record<string, string | undefined>;
  children: string;
}) {
  if (disabled) {
    return (
      <span className="btn btn-sm" aria-disabled="true" style={{ opacity: 0.4 }}>
        {children}
      </span>
    );
  }
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  query.set("page", String(page));
  return (
    <Link className="btn btn-sm" href={`/app/transactions?${query.toString()}` as never}>
      {children}
    </Link>
  );
}

function uniqueSorted(values: string[]) {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

function rangeLabel(from?: string, to?: string) {
  if (!from && !to) return null;
  const fmt = (s?: string) => {
    if (!s) return "—";
    const d = new Date(`${s}T00:00:00`);
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" }).toUpperCase();
  };
  return `${fmt(from)} — ${fmt(to)}`;
}
