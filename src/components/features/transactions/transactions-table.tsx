import clsx from "clsx";

import { CategoryIcon } from "@/components/shared/category-icon";
import { OriginalAmount } from "@/components/shared/original-amount";
import type { getTransactionsForTenant } from "@/lib/analytics";
import { formatUtcDay } from "@/lib/app-day";
import { addUtcDays, toISODate } from "@/lib/calendar/dates";
import { formatMoney } from "@/lib/format";
import { formatCategoryName } from "@/lib/spending/category";

import { CategoryPicker } from "./category-picker";

type Row = Awaited<ReturnType<typeof getTransactionsForTenant>>["rows"][number];

const NOT_COUNTED: Partial<Record<Row["bucket"], string>> = {
  transfer: "Transfer",
  settlement: "Card payment",
  savings: "Savings",
};

/** Transactions under the day they count for, newest first. */
export function TransactionsTable({
  rows,
  spentPerDay,
  today,
  ownCategories,
  canEdit,
}: {
  rows: Row[];
  /** Every match of that day, also those on another page. */
  spentPerDay: Map<string, number>;
  today: Date;
  ownCategories: string[];
  canEdit: boolean;
}) {
  const days = new Map<string, Row[]>();
  for (const row of rows) {
    const day = row.date.slice(0, 10);
    days.set(day, [...(days.get(day) ?? []), row]);
  }

  return (
    <table className="table tx-days">
      <thead>
        <tr>
          <th>Merchant</th>
          <th>Account</th>
          <th>Category</th>
          <th className="num" style={{ width: 130 }}>
            Amount
          </th>
        </tr>
      </thead>
      {[...days].map(([day, transactions]) => {
        const spent = spentPerDay.get(day) ?? 0;
        return (
          <tbody key={day}>
            <tr className="t-day">
              <th colSpan={3} scope="rowgroup">
                {dayName(day, today)}
              </th>
              <td className="num">{spent > 0 ? `${formatMoney(spent)} spent` : null}</td>
            </tr>
            {transactions.map((row) => (
              <TransactionRow
                key={row.id}
                row={row}
                ownCategories={ownCategories}
                canEdit={canEdit}
              />
            ))}
          </tbody>
        );
      })}
      {rows.length === 0 ? (
        <tbody>
          <tr>
            <td colSpan={4} className="t-none">
              No transactions match these filters.
            </td>
          </tr>
        </tbody>
      ) : null}
    </table>
  );
}

function TransactionRow({
  row,
  ownCategories,
  canEdit,
}: {
  row: Row;
  ownCategories: string[];
  canEdit: boolean;
}) {
  const notCounted = NOT_COUNTED[row.bucket];
  const isMoneyIn = row.amount < 0;
  // Banks often post a purchase a day or more after it was made.
  const boughtOn = isMoneyIn ? undefined : row.authorizedDate?.slice(0, 10);

  return (
    <tr className={clsx(notCounted && "t-quiet")}>
      <td className="t-merchant">
        <CategoryIcon category={row.category} size={24} />
        {row.name}
        {row.pending ? <span className="t-tag">Pending</span> : null}
        {notCounted ? (
          <span className="t-tag" title="Not counted as spending or income">
            {notCounted}
          </span>
        ) : null}
        {boughtOn && boughtOn !== row.date.slice(0, 10) ? (
          <span className="t-tag">
            bought {formatUtcDay(new Date(boughtOn), { month: "short", day: "numeric" })}
          </span>
        ) : null}
      </td>
      <td className="t-acct">{row.account}</td>
      <td className="t-cat">
        {canEdit && row.canRecategorize ? (
          <CategoryPicker row={row} own={ownCategories} />
        ) : (
          <span className="chip">{formatCategoryName(row.category)}</span>
        )}
      </td>
      <td className={clsx("num", isMoneyIn && !notCounted && "t-in")}>
        {formatMoney(-row.amount, { sign: true })}
        <OriginalAmount money={row.original} />
      </td>
    </tr>
  );
}

function dayName(day: string, today: Date) {
  if (day === toISODate(today)) return "Today";
  if (day === toISODate(addUtcDays(today, -1))) return "Yesterday";
  const isThisYear = day.slice(0, 4) === toISODate(today).slice(0, 4);
  return formatUtcDay(new Date(day), {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(isThisYear ? {} : { year: "numeric" }),
  });
}
