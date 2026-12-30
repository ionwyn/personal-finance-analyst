"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useMemo, useState } from "react";

import { OnScroll } from "@/components/shared/on-scroll";
import { BigNumber } from "@/components/shared/big-number";
import { Panel, SegmentedControl } from "@/components/ui";
import { addUtcDays, fromISODate, toISODate } from "@/lib/calendar/dates";
import { PAY_FREQUENCY_WORDS } from "@/lib/cycles/pay-rule";
import { formatCurrency, formatUtcDate } from "@/lib/format";
import { eventName, forecastCash, judgeWhatIf } from "@/lib/planning/forecast";
import type { PlanData, PlanSettings } from "@/lib/planning/getPlanData";

import { NumberField } from "./fields";
import type { SavePlan } from "./plan-view";
import styles from "./plan.module.scss";

const ForecastChart = dynamic(() => import("./plan-charts").then((m) => m.ForecastChart), {
  ssr: false,
  loading: () => <div className={styles.chartLoading}>Drawing chart…</div>,
});

type Horizon = "30" | "60" | "90";

export function ForecastTab({
  data,
  settings,
  onChange,
  onSave,
}: {
  data: PlanData;
  settings: PlanSettings;
  onChange: (change: Partial<PlanSettings>) => void;
  onSave: SavePlan;
}) {
  const { forecast: source, today } = data;
  const tomorrow = toISODate(addUtcDays(fromISODate(today), 1));

  const [horizon, setHorizon] = useState<Horizon>("60");
  const [cost, setCost] = useState<number | null>(null);
  const [date, setDate] = useState(tomorrow);
  const [spendChange, setSpendChange] = useState(0);

  const cushion = settings.lowBalanceAlert;
  const days = Number(horizon);
  const lastDay = toISODate(addUtcDays(fromISODate(today), days));

  const { shown, usual } = useMemo(() => {
    const run = (withWhatIf: boolean) =>
      forecastCash({
        today,
        days,
        startBalance: source.startBalance,
        events:
          withWhatIf && cost
            ? [...source.events, { date, label: "Your purchase", amount: -cost, kind: "whatif" }]
            : source.events,
        everyday: withWhatIf
          ? { ...source.everyday, perDay: source.everyday.perDay * (1 + spendChange / 100) }
          : source.everyday,
        lowBalanceAlert: cushion,
      });
    return { shown: run(true), usual: run(false) };
  }, [today, days, source, cost, date, spendChange, cushion]);

  if (source.accountNames.length === 0) {
    return (
      <section className="empty-state">
        <h2>No chequing account yet</h2>
        <p>Link a bank account to see where your balance is heading.</p>
        <Link className="btn btn-primary" href="/app/accounts">
          Go to Accounts
        </Link>
      </section>
    );
  }

  const freeToSpend = Math.max(0, usual.lowest.balance - cushion);
  const verdict = cost ? judgeWhatIf(shown, cushion) : null;
  const dateOutOfRange = Boolean(cost) && (date <= today || date > lastDay);
  const upcoming = shown.points.flatMap((point) =>
    point.events.map((event) => ({ ...event, endOfDay: point.balance }))
  );

  return (
    <>
      <div className={`kpi-grid ${styles.kpis}`}>
        <div className="kpi">
          <div className="kpi-label">In chequing today</div>
          <BigNumber value={source.startBalance} />
          <div className="kpi-meta">{source.accountNames.join(", ")}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Lowest point</div>
          <BigNumber value={shown.lowest.balance} />
          <div className="kpi-meta">{formatUtcDate(shown.lowest.date)}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">In {days} days</div>
          <BigNumber value={shown.endBalance} />
          <div className="kpi-meta">
            {formatCurrency(shown.endBalance - source.startBalance)} change
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Free to spend now</div>
          <BigNumber value={freeToSpend} />
          <div className="kpi-meta">and still keep your cushion</div>
        </div>
      </div>

      <Panel
        title="Where your chequing balance is heading"
        actions={
          <SegmentedControl<Horizon>
            label="Forecast length"
            value={horizon}
            onChange={setHorizon}
            options={[
              { value: "30", label: "30 days" },
              { value: "60", label: "60 days" },
              { value: "90", label: "90 days" },
            ]}
          />
        }
      >
        <div className={styles.chart}>
          <OnScroll>
            <ForecastChart points={shown.points} cushion={cushion} />
          </OnScroll>
        </div>
        <p className={styles.note}>
          The line is the most likely path. The shaded area shows how far it could drift if your
          spending varies as much as it usually does.
        </p>
      </Panel>

      <div className={styles.split}>
        <Panel title="Can I afford it?" widget="plan.afford">
          <div className={styles.fields}>
            <NumberField
              label="It costs"
              prefix="$"
              value={cost}
              optional
              step={10}
              placeholder="0"
              onChange={setCost}
            />
            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor="whatif-date">
                Buying it on
              </label>
              <div className={styles.fieldBox}>
                <input
                  id="whatif-date"
                  type="date"
                  value={date}
                  min={tomorrow}
                  max={lastDay}
                  onChange={(event) => event.target.value && setDate(event.target.value)}
                />
              </div>
            </div>
          </div>
          <label className={styles.slider}>
            <span>
              Everyday spending:{" "}
              <strong>
                {spendChange === 0
                  ? "as usual"
                  : `${Math.abs(spendChange)}% ${spendChange < 0 ? "less" : "more"}`}
              </strong>
            </span>
            <input
              type="range"
              min={-50}
              max={50}
              step={5}
              value={spendChange}
              onChange={(event) => setSpendChange(Number(event.target.value))}
            />
          </label>
          {dateOutOfRange ? (
            <p className={styles.note}>
              Pick a day between tomorrow and {formatUtcDate(lastDay)}, or show more days above.
            </p>
          ) : verdict ? (
            <div className={styles.verdict} data-tone={verdict.tone} role="status">
              <strong>{verdict.headline}</strong>
              <span>
                Your lowest balance would be {formatCurrency(verdict.lowest.balance)} on{" "}
                {formatUtcDate(verdict.lowest.date)}. Without it, the low is{" "}
                {formatCurrency(usual.lowest.balance)}.
              </span>
            </div>
          ) : (
            <p className={styles.note}>Enter a price to see what it does to your balance.</p>
          )}
        </Panel>

        <Panel title="What this is based on">
          <div className={styles.fields}>
            <NumberField
              label="Cushion to keep"
              prefix="$"
              step={50}
              value={settings.lowBalanceAlert}
              hint="You'll get a heads-up on the dashboard if you're headed below this."
              onChange={(value) => onChange({ lowBalanceAlert: value ?? 0 })}
              onCommit={(value) => onSave("forecast", { lowBalanceAlert: value ?? 0 })}
            />
          </div>
          <ul className={styles.basis}>
            <li>
              {source.pay ? (
                <>
                  Pay of about {formatCurrency(source.pay.amount)}{" "}
                  {PAY_FREQUENCY_WORDS[source.pay.rule.frequency]}
                  {source.pay.source === "detected" ? ", spotted in your deposits" : ""}.
                </>
              ) : (
                <>
                  No regular pay found, so none is included.{" "}
                  <Link href="/app/settings?s=pay-cycle">Set your payday</Link>
                </>
              )}
            </li>
            <li>
              {source.everyday.weeksMeasured > 0
                ? `Everyday spending of about ${formatCurrency(source.everyday.perDay)} a day, from the last ${source.everyday.weeksMeasured} weeks.`
                : "No spending history yet, so everyday spending isn't included."}
            </li>
            <li>Bills you&apos;ve already paid aren&apos;t taken off again.</li>
            <li>Card purchases count on the day you make them, not when you pay the card.</li>
            {source.cardDateAssumed ? (
              <li>
                Your card balance is assumed due in three weeks.{" "}
                <Link href="/app/settings?s=pay-cycle">Set your card payment day</Link>
              </li>
            ) : null}
            {source.unconfirmedBills > 0 ? (
              <li>
                {source.unconfirmedBills} possible{" "}
                {source.unconfirmedBills === 1 ? "bill isn't" : "bills aren't"} included until you
                confirm {source.unconfirmedBills === 1 ? "it" : "them"}.{" "}
                <Link href="/app/cycles">Review in Pay Cycles</Link>
              </li>
            ) : null}
            {source.undatedBills.length > 0 ? (
              <li>
                Not included because they have no due date: {source.undatedBills.join(", ")}.{" "}
                <Link href="/app/settings?s=pay-cycle">Add dates</Link>
              </li>
            ) : null}
            {source.savingsBalance > 0 ? (
              <li>
                {formatCurrency(source.savingsBalance)} in savings is kept separate as your backup.
              </li>
            ) : null}
          </ul>
        </Panel>
      </div>

      <Panel title="Coming up" meta={`${upcoming.length} in ${days} days`} flush>
        {upcoming.length === 0 ? (
          <p className={styles.note} style={{ padding: 16 }}>
            No pay or bills on the calendar. Confirm your regular bills in{" "}
            <Link href="/app/cycles">Pay Cycles</Link> to see them here.
          </p>
        ) : (
          <div className={styles.tableScroll}>
            <table className={`table fits ${styles.comingUp}`}>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>What</th>
                  <th className="num">Amount</th>
                  <th className="num">End-of-day balance</th>
                </tr>
              </thead>
              <tbody>
                {upcoming.map((event, index) => (
                  <tr key={`${event.date}-${event.label}-${index}`}>
                    <td>{formatUtcDate(event.date)}</td>
                    <td>{eventName(event)}</td>
                    <td className={`num ${event.amount > 0 ? "pos" : ""}`}>
                      {event.amount > 0 ? "+" : "−"}
                      {formatCurrency(Math.abs(event.amount))}
                    </td>
                    <td
                      className={`num ${event.endOfDay < cushion ? "neg" : ""}`}
                      data-label="Leaves"
                    >
                      {formatCurrency(event.endOfDay)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}
