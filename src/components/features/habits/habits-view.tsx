import { PageHeader, Panel } from "@/components/ui";
import {
  type CheckHabit,
  LOOK_BACK_DAYS,
  MARKET_DAYS_NEEDED,
  PURCHASES_NEEDED,
  type ResearchHabit,
  WATCHED_NEEDED,
  type WatchHabit,
} from "@/lib/habits/habits";
import type { Habits } from "@/lib/habits/store";

import { Bars } from "./bars";
import { DecisionJournal } from "./decision-journal";
import { HabitControls } from "./habit-controls";
import styles from "./habits.module.scss";
import { dayLabel } from "./labels";

const ROWS_SHOWN = 10;

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function minutes(seconds: number) {
  if (seconds < 60) return "under a minute";
  return count(Math.round(seconds / 60), "minute");
}

export function HabitsView({ habits }: { habits: Habits }) {
  return (
    <>
      <PageHeader title="Habits" subtitle="Only you can see this page" />
      {habits.on ? (
        <>
          <DecisionJournal notes={habits.notes} calibration={habits.calibration} />
          <Checks habit={habits.checks} hasHistory={habits.hasPortfolioHistory} />
          <div className={styles.columns}>
            <Research habit={habits.research} />
            <Watching habit={habits.watching} />
          </div>
        </>
      ) : null}
      <HabitControls
        on={habits.on}
        since={habits.since ? dayLabel(habits.since) : null}
        hasRecords={habits.hasRecords}
      />
    </>
  );
}

function Checks({ habit, hasHistory }: { habit: CheckHabit; hasHistory: boolean }) {
  const { up, down, verdict } = habit;
  const most = Math.max(up.perDay, down.perDay);
  const still = (days: number) => Math.max(0, MARKET_DAYS_NEEDED - days);

  return (
    <Panel title="When you check your portfolio">
      {!hasHistory ? (
        <p className={styles.text}>
          This compares days your portfolio rose with days it fell, so it needs a portfolio with
          some history.
        </p>
      ) : verdict === "too-early" ? (
        <p className={styles.text}>
          Too early to tell. This needs {MARKET_DAYS_NEEDED} days when your portfolio rose and{" "}
          {MARKET_DAYS_NEEDED} when it fell. Still to come: {still(up.days)} up and{" "}
          {still(down.days)} down.
        </p>
      ) : (
        <>
          <p className={styles.finding}>
            {verdict === "more-when-down"
              ? "You check more on days your portfolio falls."
              : verdict === "more-when-up"
                ? "You check more on days your portfolio rises."
                : "No clear difference between days it rises and days it falls."}
          </p>
          <p className={styles.text}>
            {verdict === "no-difference"
              ? "A gap like the one below can easily come from luck."
              : "A gap this big would come up by luck less than once in 100 times."}
          </p>
          <Bars
            rows={[
              { name: "Up days", ...up },
              { name: "Down days", ...down },
            ].map(({ name, days, perDay }) => ({
              name: `${name} (${days})`,
              share: most > 0 ? perDay / most : 0,
              value: `${perDay.toFixed(1)} a day`,
            }))}
          />
        </>
      )}
    </Panel>
  );
}

function Research({ habit }: { habit: ResearchHabit }) {
  const { purchases, usual, newPurchases } = habit;
  return (
    <Panel title="Reading before you buy" flush>
      <div className={styles.lead}>
        {usual === null ? (
          <p className={styles.text}>
            Too early to tell. This needs {PURCHASES_NEEDED} purchases of something new, each made
            after habits had been on for {LOOK_BACK_DAYS} days. So far: {newPurchases}.
          </p>
        ) : (
          <>
            <p className={styles.finding}>
              {usual === 0
                ? "You usually buy something new without opening its page here."
                : `Before buying something new, you usually spend ${minutes(usual)} on its page.`}
            </p>
            <p className={styles.text}>
              Time in the {LOOK_BACK_DAYS} days before. Reading you do elsewhere isn’t counted.
            </p>
          </>
        )}
      </div>
      {purchases.length > 0 ? (
        <Rows
          rows={purchases.map(({ symbol, day, seconds, isNew }) => ({
            name: symbol,
            detail: `${isNew ? "New" : "More of it"} · ${dayLabel(day)}`,
            value: seconds === 0 ? "Not opened" : minutes(seconds),
          }))}
        />
      ) : null}
    </Panel>
  );
}

/** The latest few, each with what matters about it on the right. */
function Rows({ rows }: { rows: { name: string; detail: string; value: string }[] }) {
  return (
    <ul className={styles.rows}>
      {rows.slice(0, ROWS_SHOWN).map(({ name, detail, value }, i) => (
        <li key={i}>
          <span>
            <strong>{name}</strong> {detail}
          </span>
          <span>{value}</span>
        </li>
      ))}
    </ul>
  );
}

const OUTCOME = {
  bought: (days: number) =>
    days === 0 ? "Bought the same day" : `Bought after ${count(days, "day")}`,
  dropped: (days: number) =>
    days === 0 ? "Removed the same day" : `Removed after ${count(days, "day")}`,
  watching: (days: number) => (days === 0 ? "Added today" : `Watching for ${count(days, "day")}`),
};

function Watching({ habit }: { habit: WatchHabit }) {
  const { watched, bought, dropped, usualDaysToBuy } = habit;
  return (
    <Panel title="From watchlist to purchase" flush>
      <div className={styles.lead}>
        {watched.length < WATCHED_NEEDED ? (
          <p className={styles.text}>
            Too early to tell. This needs {WATCHED_NEEDED} additions to your watchlist since you
            turned habits on. So far: {watched.length}.
          </p>
        ) : (
          <>
            <p className={styles.finding}>
              You bought {bought} of the {watched.length} you added
              {usualDaysToBuy === null
                ? "."
                : usualDaysToBuy < 1
                  ? ", usually the same day."
                  : `, usually after ${count(Math.round(usualDaysToBuy), "day")}.`}
            </p>
            <p className={styles.text}>
              You removed {dropped} without buying, and are still watching{" "}
              {watched.length - bought - dropped}.
            </p>
          </>
        )}
      </div>
      {watched.length > 0 ? (
        <Rows
          rows={watched.map(({ symbol, day, outcome, days }) => ({
            name: symbol,
            detail: `Added ${dayLabel(day)}`,
            value: OUTCOME[outcome](days),
          }))}
        />
      ) : null}
    </Panel>
  );
}
