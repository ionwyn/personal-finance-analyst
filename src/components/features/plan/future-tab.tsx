"use client";

import dynamic from "next/dynamic";
import { useMemo } from "react";

import { OnScroll } from "@/components/shared/on-scroll";
import { BigNumber } from "@/components/shared/big-number";
import { Panel } from "@/components/ui";
import { formatCurrency } from "@/lib/format";
import { projectLongTerm, VOLATILITY_PCT } from "@/lib/planning/longterm";
import type { PlanData, PlanSettings } from "@/lib/planning/getPlanData";

import { NumberField } from "./fields";
import type { SavePlan } from "./plan-view";
import styles from "./plan.module.scss";

const FutureChart = dynamic(() => import("./plan-charts").then((m) => m.FutureChart), {
  ssr: false,
  loading: () => <div className={styles.chartLoading}>Drawing chart…</div>,
});

const MIN_YEARS = 20;
const MAX_YEARS = 50;

export function FutureTab({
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
  const { investments, measuredContribution, measuredAnnualSpending } = data.longTerm;
  const contribution = settings.monthlyContribution ?? measuredContribution;
  const spending = settings.annualSpending ?? measuredAnnualSpending;
  const { annualReturnPct, inflationPct, withdrawalRatePct, currentAge } = settings;

  const { result, shownYears } = useMemo(() => {
    const full = projectLongTerm({
      startingAmount: investments,
      monthlyContribution: contribution,
      annualSpending: spending,
      annualReturnPct,
      inflationPct,
      withdrawalRatePct,
      years: MAX_YEARS,
    });
    const years = Math.min(MAX_YEARS, Math.max(MIN_YEARS, (full.yearsToTarget ?? MAX_YEARS) + 5));
    return { result: { ...full, bands: full.bands.slice(0, years + 1) }, shownYears: years };
  }, [investments, contribution, spending, annualReturnPct, inflationPct, withdrawalRatePct]);

  const years = result.yearsToTarget;
  const when = (year: number) =>
    currentAge === null ? `Year ${year}` : `Age ${currentAge + year}`;
  const checkpoints = result.bands.filter((band) => band.year > 0 && band.year % 5 === 0);

  const field = (key: keyof PlanSettings) => ({
    onChange: (value: number | null) => onChange({ [key]: value }),
    onCommit: (value: number | null) => onSave("future", { [key]: value }),
  });

  return (
    <>
      <div className={`kpi-grid ${styles.kpis}`}>
        <div className="kpi">
          <div className="kpi-label">Invested today</div>
          <BigNumber value={investments} />
          <div className="kpi-meta">from Portfolio</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Work-optional amount</div>
          <BigNumber value={result.target} />
          <div className="kpi-meta">{withdrawalRatePct}% a year covers your spending</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Likely to get there</div>
          <span className="kpi-value">
            {result.target <= 0
              ? "—"
              : years === null
                ? "50+ years"
                : years === 0
                  ? "Now"
                  : currentAge === null
                    ? `${years} years`
                    : `Age ${currentAge + years}`}
          </span>
          <div className="kpi-meta">
            {years && currentAge !== null ? `in about ${years} years, ` : ""}in middling markets
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Chance within 25 years</div>
          <span className="kpi-value">
            {result.target > 0 ? `${Math.round(result.chanceByYear[25] * 100)}%` : "—"}
          </span>
          <div className="kpi-meta">of 800 simulated markets</div>
        </div>
      </div>

      <div className={styles.split}>
        <Panel title="Your plan">
          <div className={styles.fields}>
            <NumberField
              label="Investing each month"
              prefix="$"
              step={50}
              optional
              value={settings.monthlyContribution}
              placeholder={String(measuredContribution)}
              hint={
                settings.monthlyContribution === null
                  ? `Using ${formatCurrency(measuredContribution)}, what you've had left over lately.`
                  : "Clear it to use what you've had left over lately."
              }
              {...field("monthlyContribution")}
            />
            <NumberField
              label="Spending a year, later on"
              prefix="$"
              step={1000}
              optional
              value={settings.annualSpending}
              placeholder={String(measuredAnnualSpending)}
              hint={
                settings.annualSpending === null
                  ? `Using ${formatCurrency(measuredAnnualSpending)}, your current pace.`
                  : "Clear it to use your current pace."
              }
              {...field("annualSpending")}
            />
            <NumberField
              label="Your age"
              min={16}
              max={100}
              optional
              value={currentAge}
              hint="Optional. Shows ages instead of years."
              {...field("currentAge")}
            />
          </div>
        </Panel>
        <Panel title="Assumptions">
          <div className={styles.fields}>
            <NumberField
              label="Yearly return"
              suffix="%"
              max={15}
              step={0.1}
              value={annualReturnPct}
              {...field("annualReturnPct")}
            />
            <NumberField
              label="Inflation"
              suffix="%"
              max={15}
              step={0.1}
              value={inflationPct}
              {...field("inflationPct")}
            />
            <NumberField
              label="Yearly withdrawal"
              suffix="%"
              min={1}
              max={10}
              step={0.1}
              value={withdrawalRatePct}
              hint="How much of the pot you'd spend each year. 4% is a common starting point."
              {...field("withdrawalRatePct")}
            />
          </div>
        </Panel>
      </div>

      <Panel title="How it could grow" meta={`Next ${shownYears} years · today's dollars`}>
        <div className={styles.chart}>
          <OnScroll>
            <FutureChart result={result} age={currentAge} />
          </OnScroll>
        </div>
        <p className={styles.note}>
          The line is the middle outcome. Eight in ten simulated futures land in the shaded area,
          assuming markets swing about {VOLATILITY_PCT}% in a typical year. Taxes, fees and pensions
          such as CPP aren&rsquo;t included.
        </p>
        <details className={styles.details}>
          <summary>Show the numbers</summary>
          <div className={styles.tableScroll}>
            <table className="table" style={{ width: "100%" }}>
              <thead>
                <tr>
                  <th>When</th>
                  <th className="num">Poor markets</th>
                  <th className="num">Middle</th>
                  <th className="num">Good markets</th>
                  <th className="num" style={{ whiteSpace: "normal" }}>
                    Chance of being work-optional
                  </th>
                </tr>
              </thead>
              <tbody>
                {checkpoints.map((band) => (
                  <tr key={band.year}>
                    <td>{when(band.year)}</td>
                    <td className="num">{formatCurrency(Math.round(band.low))}</td>
                    <td className="num">{formatCurrency(Math.round(band.middle))}</td>
                    <td className="num">{formatCurrency(Math.round(band.high))}</td>
                    <td className="num">{Math.round(result.chanceByYear[band.year] * 100)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </Panel>
    </>
  );
}
