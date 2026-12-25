"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { PageHeader, Panel, SegmentedControl } from "@/components/ui";
import { requestApi } from "@/lib/client-api";
import type { HealthReport } from "@/lib/planning/health";
import type { PlanData, PlanSettings } from "@/lib/planning/getPlanData";
import { track } from "@/lib/telemetry/client";

import { DebtTab } from "./debt-tab";
import { ForecastTab } from "./forecast-tab";
import { FutureTab } from "./future-tab";
import type { PlanTab } from "./plan-tabs";
import styles from "./plan.module.scss";

export type SavePlan = (section: PlanTab, change: Partial<PlanSettings>) => void;

export function PlanView({
  data,
  initialTab,
  canSave,
}: {
  data: PlanData;
  initialTab: PlanTab;
  canSave: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<PlanTab>(initialTab);
  const [settings, setSettings] = useState(data.settings);
  const [error, setError] = useState<string | null>(null);

  function selectTab(next: PlanTab) {
    setTab(next);
    // Keep the address shareable without re-running the server page.
    window.history.replaceState(null, "", `/app/plan?tab=${next}`);
  }

  const update = (change: Partial<PlanSettings>) =>
    setSettings((current) => ({ ...current, ...change }));

  const save: SavePlan = (section, change) => {
    update(change);
    if (!canSave) return;
    setError(null);
    requestApi("/api/settings/plan", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(change),
    })
      .then(() => {
        track("plan_changed", { section });
        // The cushion feeds the health check, which is worked out on the server.
        if ("lowBalanceAlert" in change) router.refresh();
      })
      .catch(() => setError("Couldn't save that change. It'll be lost when you leave this page."));
  };

  return (
    <>
      <PageHeader
        title="Planning"
        subtitle="ESTIMATES FROM YOUR OWN NUMBERS · NOT FINANCIAL ADVICE"
        actions={
          <SegmentedControl<PlanTab>
            label="Plan section"
            block
            value={tab}
            onChange={selectTab}
            options={[
              { value: "forecast", label: "Cash forecast" },
              { value: "debt", label: "Debt payoff" },
              { value: "future", label: "Long term" },
            ]}
          />
        }
      />

      {error ? (
        <p className="inline-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className={styles.sections}>
        <div className={styles.healthSlot}>
          <HealthPanel report={data.health} />
        </div>

        {tab === "forecast" ? (
          <ForecastTab data={data} settings={settings} onChange={update} onSave={save} />
        ) : null}
        {tab === "debt" ? (
          <DebtTab
            debts={data.debts}
            settings={settings}
            canSave={canSave}
            onChange={update}
            onSave={save}
          />
        ) : null}
        {tab === "future" ? (
          <FutureTab data={data} settings={settings} onChange={update} onSave={save} />
        ) : null}
      </div>
    </>
  );
}

function healthColor(score: number) {
  if (score >= 70) return "var(--pos)";
  return score >= 40 ? "var(--warn)" : "var(--neg)";
}

function HealthPanel({ report }: { report: HealthReport }) {
  if (report.score === null) return null;
  return (
    <Panel title="Financial health" widget="plan.health" meta={`${report.score} / 100`} flush>
      <div className={styles.health}>
        {report.checks.map((check) => (
          <div key={check.id} className={styles.healthCheck}>
            <div className={styles.healthHead}>
              <span>{check.label}</span>
              <span className={styles.healthValue}>{check.value}</span>
            </div>
            <div className={styles.meter} aria-hidden="true">
              <div style={{ width: `${check.score}%`, background: healthColor(check.score) }} />
            </div>
            <p>{check.detail}</p>
          </div>
        ))}
      </div>
    </Panel>
  );
}
