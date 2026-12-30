import type { Metadata } from "next";
import Link from "next/link";

import {
  ExportCsvButton,
  TransactionsToolbar,
} from "@/components/features/transactions/transactions-toolbar";
import { TransactionsTable } from "@/components/features/transactions/transactions-table";
import { LinkBankFirst } from "@/components/shared/link-first";

import {
  getSpentPerDay,
  getTransactionFilterOptions,
  getTransactionsForTenant,
  TRANSACTIONS_PAGE_SIZE,
} from "@/lib/analytics";
import { addUtcDays, toISODate } from "@/lib/calendar/dates";
import { formatMoney, formatMonthDay, formatUtcDate } from "@/lib/format";
import { hasBankAccount } from "@/lib/linked";
import { getSessionTenant } from "@/lib/session";
import { categoryColor } from "@/lib/spending/color";
import { listCategories } from "@/lib/spending/recategorize";
import { validDay } from "@/lib/transaction-filters";
import { visitorToday } from "@/lib/visitor-zone";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Transactions" };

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

  if (!(await hasBankAccount(tenantId))) {
    return (
      <LinkBankFirst page="Transactions" heading="Link a bank or card" canLink={!isDemo}>
        Then everything you buy and earn is listed here, day by day, ready to search and sort into
        categories.
      </LinkBankFirst>
    );
  }

  const today = await visitorToday();
  const defaultTo = toISODate(today);
  const defaultFrom = toISODate(addUtcDays(today, -29));

  const from = validDay(params.from) ?? defaultFrom;
  const to = validDay(params.to) ?? defaultTo;

  const filters = {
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
  };
  const [
    { rows: transactions, total: totalCount, page, pageCount, income, spend, excludedCount },
    spentPerDay,
    options,
    ownCategories,
  ] = await Promise.all([
    getTransactionsForTenant({ ...filters, page: Number(params.page) || 1 }),
    getSpentPerDay(filters),
    getTransactionFilterOptions(filters),
    !isDemo && tenantId ? listCategories(tenantId) : [],
  ]);
  const ownNames = ownCategories.map((category) => category.name);

  const net = income - spend;
  const firstRow = (page - 1) * TRANSACTIONS_PAGE_SIZE + 1;

  const categoryColors = Object.fromEntries(
    options.categories.map((category) => [category, categoryColor(category)])
  );

  const subLine = [
    `${totalCount} rows`,
    excludedCount > 0 ? `${excludedCount} not counted` : null,
    rangeLabel(from, to, today),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Transactions</h1>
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
          <div className="val pos">{formatMoney(income, { sign: true })}</div>
        </div>
        <div className="cell">
          <div className="lbl">Spending</div>
          <div className="val">{formatMoney(-spend, { sign: true })}</div>
        </div>
        <div className="cell">
          <div className="lbl">Net</div>
          <div className="val" style={{ color: net >= 0 ? "var(--pos)" : "var(--neg)" }}>
            {formatMoney(net, { sign: true })}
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
        categoryOptions={options.categories}
        accountOptions={options.accounts}
        categoryColors={categoryColors}
      />

      <div className="panel">
        <div
          className="panel-body flush"
          style={{ maxHeight: "calc(100vh - 360px)", overflow: "auto" }}
        >
          <TransactionsTable
            rows={transactions}
            spentPerDay={spentPerDay}
            today={today}
            ownCategories={ownNames}
            canEdit={!isDemo}
          />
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

/** With the years, unless both days are in this one. */
function rangeLabel(from: string, to: string, today: Date) {
  const thisYear = String(today.getUTCFullYear());
  const format = [from, to].every((day) => day.startsWith(thisYear))
    ? formatMonthDay
    : formatUtcDate;
  return `${format(from)} – ${format(to)}`;
}
