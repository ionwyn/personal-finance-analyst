import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { BigNumber } from "@/components/shared/big-number";
import { PageHeader, Panel } from "@/components/ui";
import { formatUtcDay } from "@/lib/app-day";
import { fromISODate } from "@/lib/calendar/dates";
import { formatCurrency, formatUtcDate } from "@/lib/format";
import type { RecapData } from "@/lib/recap/getRecapData";
import type { Recap, RecapDay } from "@/lib/recap/recap";

import styles from "./recap.module.scss";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const wholeMoney = (value: number) => formatCurrency(Math.round(value)).replace(/\.00$/, "");
const monthName = (month: string) =>
  formatUtcDay(fromISODate(`${month}-01`), { month: "long", year: "numeric" });
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** One sentence that sums the month up. */
function headline(recap: Recap): string {
  if (recap.spent === 0) return "Nothing spent yet.";
  if (recap.usualSpent === null) return `You've spent ${wholeMoney(recap.spent)}.`;
  const difference = recap.spent - recap.usualSpent;
  const soFar = recap.isComplete ? "" : " by this point";
  if (Math.abs(difference) < recap.usualSpent * 0.03) {
    return `Right on your usual spending${soFar}.`;
  }
  return difference < 0
    ? `${wholeMoney(-difference)} less than you usually spend${soFar}.`
    : `${wholeMoney(difference)} more than you usually spend${soFar}.`;
}

export function RecapView({ data }: { data: RecapData }) {
  const { recap, month } = data;
  const kept = recap.income - recap.spent;

  return (
    <>
      <PageHeader
        title={monthName(month)}
        subtitle={headline(recap)}
        actions={
          <nav className={styles.monthNav} aria-label="Month">
            <MonthLink month={data.previousMonth} label="Previous month" direction="back" />
            <MonthLink month={data.nextMonth} label="Next month" direction="forward" />
          </nav>
        }
      />

      <div className={`kpi-grid ${styles.kpis}`}>
        <div className="kpi">
          <div className="kpi-label">Spent</div>
          <BigNumber value={recap.spent} />
          <div className="kpi-meta">
            {recap.usualSpent === null
              ? "no earlier months to compare"
              : `usually ${wholeMoney(recap.usualSpent)}${recap.isComplete ? "" : " by now"}`}
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-label">{kept >= 0 ? "Kept" : "Over income"}</div>
          <BigNumber value={Math.abs(kept)} />
          <div className="kpi-meta">of {wholeMoney(recap.income)} earned</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">No-spend days</div>
          <span className="kpi-value">{recap.noSpendDays}</span>
          <div className="kpi-meta">
            {recap.bestNoSpend
              ? recap.isComplete && recap.noSpendDays > recap.bestNoSpend.days
                ? "your best in four months"
                : `best lately: ${recap.bestNoSpend.days}`
              : "regular bills don't count"}
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-label">
            {recap.currentStreak ? "Current no-spend streak" : "Longest no-spend streak"}
          </div>
          <span className="kpi-value">
            {plural(recap.currentStreak || recap.longestStreak, "day")}
          </span>
          <div className="kpi-meta">
            {recap.currentStreak
              ? recap.currentStreak >= recap.longestStreak
                ? "your longest this month"
                : `longest this month: ${plural(recap.longestStreak, "day")}`
              : "in a row"}
          </div>
        </div>
      </div>

      <div className={styles.split}>
        <Panel title="Day by day">
          <SpendCalendar days={recap.days} />
          <div className={styles.legend}>
            <span>Less</span>
            {[1, 2, 3, 4].map((level) => (
              <i key={level} data-level={level} />
            ))}
            <span>More</span>
            <i data-level={0} className={styles.legendQuiet} />
            <span>Nothing spent</span>
          </div>
          <p className={styles.note}>
            Regular bills aren&rsquo;t included. Pick a day to see its transactions.
          </p>
        </Panel>

        <div className={styles.stack}>
          <Panel title="Highlights" widget="recap.highlights" flush>
            <dl className={styles.facts}>
              <div>
                <dt>Biggest day</dt>
                <dd>
                  {recap.biggestDay
                    ? `${formatUtcDate(recap.biggestDay.date)} · ${formatCurrency(recap.biggestDay.spent)}`
                    : "—"}
                </dd>
              </div>
              <div>
                <dt>Biggest purchase</dt>
                <dd>
                  {recap.biggestPurchase
                    ? `${recap.biggestPurchase.merchant} · ${formatCurrency(recap.biggestPurchase.amount)}`
                    : "—"}
                </dd>
              </div>
            </dl>
          </Panel>
          <Panel title="Your regular spots" flush>
            {recap.favourites.length === 0 ? (
              <p className={styles.empty}>Nowhere yet this month.</p>
            ) : (
              <ol className={styles.places}>
                {recap.favourites.map((place) => (
                  <li key={place.merchant}>
                    <span>{place.merchant}</span>
                    <span className={styles.visits}>{plural(place.visits, "visit")}</span>
                    <span className={styles.amount}>{formatCurrency(place.spent)}</span>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
        </div>
      </div>

      {recap.movers.length > 0 ? (
        <Panel title="What changed" meta="AGAINST YOUR RECENT AVERAGE" flush>
          <Movers movers={recap.movers} />
        </Panel>
      ) : null}
    </>
  );
}

function MonthLink({
  month,
  label,
  direction,
}: {
  month: string | null;
  label: string;
  direction: "back" | "forward";
}) {
  const Icon = direction === "back" ? ChevronLeft : ChevronRight;
  if (!month) {
    return (
      <span className="btn btn-sm" aria-disabled="true" style={{ opacity: 0.4 }}>
        <Icon size={13} aria-hidden="true" />
      </span>
    );
  }
  return (
    <Link
      className="btn btn-sm"
      href={`/app/recap?month=${month}` as Route}
      aria-label={`${label}, ${monthName(month)}`}
    >
      <Icon size={13} aria-hidden="true" />
    </Link>
  );
}

function SpendCalendar({ days }: { days: RecapDay[] }) {
  const offset = fromISODate(days[0].date).getUTCDay();
  return (
    <div className={styles.calendar}>
      {WEEKDAYS.map((day) => (
        <span key={day} className={styles.weekday}>
          {day}
        </span>
      ))}
      {Array.from({ length: offset }, (_, i) => (
        <span key={`blank-${i}`} />
      ))}
      {days.map((day) => {
        const number = Number(day.date.slice(8, 10));
        if (day.isFuture) {
          return (
            <span key={day.date} className={styles.day} data-future="true">
              <span className={styles.dayNumber}>{number}</span>
            </span>
          );
        }
        const spent = day.spent > 0 ? `${formatCurrency(day.spent)} spent` : "nothing spent";
        const bills = day.bills > 0 ? `, plus ${formatCurrency(day.bills)} in bills` : "";
        return (
          <Link
            key={day.date}
            href={`/app/transactions?from=${day.date}&to=${day.date}` as Route}
            className={styles.day}
            data-level={day.level}
            title={`${formatUtcDate(day.date)}: ${spent}${bills}`}
            aria-label={`${formatUtcDate(day.date)}: ${spent}${bills}`}
          >
            <span className={styles.dayNumber}>{number}</span>
            {day.spent > 0 ? (
              <span className={styles.dayAmount}>{wholeMoney(day.spent)}</span>
            ) : null}
          </Link>
        );
      })}
    </div>
  );
}

function Movers({ movers }: { movers: Recap["movers"] }) {
  const largest = Math.max(...movers.map((m) => Math.abs(m.now - m.usual)));
  return (
    <ul className={styles.movers}>
      {movers.map(({ category, now, usual }) => {
        const change = now - usual;
        const width = `${(Math.abs(change) / largest) * 50}%`;
        return (
          <li key={category}>
            <span>{category}</span>
            <span className={styles.track} aria-hidden="true">
              <i
                data-direction={change > 0 ? "up" : "down"}
                style={change > 0 ? { left: "50%", width } : { right: "50%", width }}
              />
            </span>
            <span className={styles.amount}>
              {change > 0 ? "+" : "−"}
              {wholeMoney(Math.abs(change))}
            </span>
            <span className={styles.visits}>
              {wholeMoney(now)} vs {wholeMoney(usual)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
