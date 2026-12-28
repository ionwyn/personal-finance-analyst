import type { Metadata } from "next";
import Link from "next/link";

import { Input, Panel } from "@/components/ui";
import { formatMoney, formatPlaidDate } from "@/lib/format";
import { searchTenant } from "@/lib/search/global-search";
import { MIN_QUERY_LENGTH } from "@/lib/search/shared";
import { getSessionTenant } from "@/lib/session";

import styles from "@/components/features/search/search.module.scss";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Search" };

const TRANSACTION_LIMIT = 100;
const MERCHANT_LIMIT = 20;

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { tenantId } = await getSessionTenant();
  const q = ((await searchParams).q ?? "").trim();

  const result =
    tenantId && q.length >= MIN_QUERY_LENGTH
      ? await searchTenant(tenantId, q, {
          transactionLimit: TRANSACTION_LIMIT,
          merchantLimit: MERCHANT_LIMIT,
        })
      : null;

  const sub = result
    ? `${result.transactionTotal} TRANSACTIONS · ${result.merchants.length} MERCHANTS · ALL HISTORY`
    : "TRANSACTIONS & MERCHANTS · ALL HISTORY";

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Search</h1>
          <div className="page-sub">{sub}</div>
        </div>
      </div>

      <form action="/app/search" method="get" className={styles.form} role="search">
        <Input
          name="q"
          type="search"
          defaultValue={q}
          placeholder="Merchant, description or amount (e.g. 184.20)"
          aria-label="Search transactions and merchants"
          autoFocus={!q}
          className={styles.input}
        />
      </form>

      {!result ? (
        <div className={styles.hint}>
          Type at least {MIN_QUERY_LENGTH} characters. Amounts match either direction, so “45” finds
          both a $45 charge and a $45 refund.
        </div>
      ) : (
        <div className={styles.stack}>
          {result.merchants.length > 0 ? (
            <Panel title="Merchants" meta={`${result.merchants.length}`} flush>
              <table className={`table ${styles.merchantTable}`}>
                <thead>
                  <tr>
                    <th>Merchant</th>
                    <th className="num">Transactions</th>
                    <th className={`num ${styles.hideSm}`}>Last seen</th>
                    <th className="num">Net</th>
                  </tr>
                </thead>
                <tbody>
                  {result.merchants.map((m) => (
                    <tr key={m.name}>
                      <td className="t-merchant">
                        <Link href={m.href as never} className={styles.rowLink}>
                          {m.name}
                        </Link>
                      </td>
                      <td className={`num mono ${styles.countCell}`}>
                        {m.count}
                        <span className={styles.showSm}>
                          {m.count === 1 ? " transaction" : " transactions"}
                        </span>
                      </td>
                      <td className={`num mono ${styles.lastSeenCell}`}>
                        {m.lastDate ? formatPlaidDate(m.lastDate) : "—"}
                      </td>
                      <td
                        className="num"
                        style={{ color: m.net < 0 ? "var(--pos)" : "var(--neg)" }}
                      >
                        {formatMoney(-m.net, { sign: true })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          ) : null}

          <Panel
            title="Transactions"
            meta={
              result.transactionTotal > result.transactions.length
                ? `SHOWING ${result.transactions.length} OF ${result.transactionTotal}`
                : `${result.transactionTotal}`
            }
            flush
          >
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: 110 }}>Date</th>
                  <th>Merchant</th>
                  <th className={styles.hideSm}>Account</th>
                  <th className="num" style={{ width: 130 }}>
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody>
                {result.transactions.map((t) => (
                  <tr key={t.id}>
                    <td className="t-date">{formatPlaidDate(t.date)}</td>
                    <td className="t-merchant">
                      <Link href={t.href as never} className={styles.rowLink}>
                        {t.name}
                      </Link>
                      {t.pending ? <span className={styles.tag}>Pending</span> : null}
                    </td>
                    <td className={`t-acct ${styles.hideSm}`}>{t.account}</td>
                    <td
                      className="num"
                      style={{ color: t.amount < 0 ? "var(--pos)" : "var(--neg)" }}
                    >
                      {formatMoney(-t.amount, { sign: true })}
                    </td>
                  </tr>
                ))}
                {result.transactions.length === 0 ? (
                  <tr>
                    <td colSpan={4} className={styles.emptyRow}>
                      NO MATCHING TRANSACTIONS
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </Panel>
        </div>
      )}
    </>
  );
}
