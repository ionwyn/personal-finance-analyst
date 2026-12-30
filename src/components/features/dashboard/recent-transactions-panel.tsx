import Link from "next/link";
import clsx from "clsx";
import { ChevronRight } from "lucide-react";

import { CategoryIcon } from "@/components/shared/category-icon";
import { OriginalAmount } from "@/components/shared/original-amount";
import { formatMoney, formatPlaidDate } from "@/lib/format";
import { formatCategoryName } from "@/lib/spending/category";

import type { DashboardSpending } from "./types";

export function RecentTransactionsPanel({
  transactions,
}: {
  transactions: DashboardSpending["recentTransactions"];
}) {
  return (
    <div className="panel" data-widget="dashboard.transactions">
      <div className="panel-head">
        <div className="panel-title">Recent transactions</div>
        <Link
          className="panel-meta"
          href="/app/transactions"
          style={{ display: "flex", alignItems: "center", gap: 4, color: "var(--text-2)" }}
        >
          View all <ChevronRight size={12} />
        </Link>
      </div>
      <div className="panel-body flush">
        <table className="table">
          <thead>
            <tr>
              <th style={{ width: 80 }}>Date</th>
              <th>Merchant</th>
              <th>Account</th>
              <th>Category</th>
              <th className="num">Amount</th>
            </tr>
          </thead>
          <tbody>
            {transactions.map((t) => (
              <tr key={t.id}>
                <td className="t-date">{formatPlaidDate(t.date)}</td>
                <td className="t-merchant">
                  <CategoryIcon category={t.category} size={24} />
                  {t.name}
                </td>
                <td className="t-acct">{t.account}</td>
                <td className="t-cat">
                  <span className="chip">{formatCategoryName(t.category)}</span>
                </td>
                <td className={clsx("num", t.amount < 0 && "t-in")}>
                  {formatMoney(-t.amount, { sign: true })}
                  <OriginalAmount money={t.original} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
