"use client";

import { Plus, Trash2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { OnScroll } from "@/components/shared/on-scroll";
import chartStyles from "@/components/shared/charts.module.scss";
import { Button, IconButton, Panel } from "@/components/ui";
import { requestApi } from "@/lib/client-api";
import { formatCurrency } from "@/lib/format";
import {
  type DebtInput,
  type PayoffResult,
  type PayoffStrategy,
  simulatePayoff,
} from "@/lib/planning/debt";
import type { PlanDebt, PlanSettings } from "@/lib/planning/getPlanData";
import { formSubmitted } from "@/lib/telemetry/capture";
import { track } from "@/lib/telemetry/client";

import { NumberField } from "./fields";
import type { SavePlan } from "./plan-view";
import styles from "./plan.module.scss";

const DebtChart = dynamic(() => import("./plan-charts").then((m) => m.DebtChart), {
  ssr: false,
  loading: () => <div className={styles.chartLoading}>Drawing chart…</div>,
});

const STRATEGIES: { key: PayoffStrategy; label: string; why: string; color: string }[] = [
  {
    key: "avalanche",
    label: "Highest rate first",
    why: "Costs the least interest.",
    color: "var(--cat-1)",
  },
  {
    key: "snowball",
    label: "Smallest balance first",
    why: "Clears a whole debt soonest, which helps some people stick with it.",
    color: "var(--cat-2)",
  },
  {
    key: "minimum",
    label: "Minimums only",
    why: "What happens if nothing changes.",
    color: "var(--text-3)",
  },
];

export function formatMonths(months: number | null): string {
  if (months === null) return "Never";
  if (months === 0) return "Done";
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return [years ? `${years} yr` : "", rest ? `${rest} mo` : ""].filter(Boolean).join(" ");
}

type NewDebt = { name: string; balance: number | null; apr: number | null; min: number | null };
const EMPTY_DEBT: NewDebt = { name: "", balance: null, apr: null, min: null };

export function DebtTab({
  debts,
  settings,
  canSave,
  onChange,
  onSave,
}: {
  debts: PlanDebt[];
  settings: PlanSettings;
  canSave: boolean;
  onChange: (change: Partial<PlanSettings>) => void;
  onSave: SavePlan;
}) {
  const router = useRouter();
  // Edits by row, so the comparison follows along before anything is saved.
  const [edits, setEdits] = useState<Record<string, Partial<PlanDebt>>>({});
  const [draft, setDraft] = useState<NewDebt | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rows = debts.map((debt) => ({ ...debt, ...edits[rowKey(debt)] }));
  const ready = rows.filter(
    (debt): debt is PlanDebt & { aprPct: number; minPayment: number } =>
      debt.balance > 0 && debt.aprPct !== null && debt.minPayment !== null && debt.minPayment > 0
  );
  const missing = rows.filter((debt) => debt.balance > 0 && !ready.some((r) => r === debt));
  // Cheap enough to redo on every keystroke.
  const inputs: DebtInput[] = ready.map((debt) => ({
    id: rowKey(debt),
    name: debt.name,
    balance: debt.balance,
    aprPct: debt.aprPct,
    minPayment: debt.minPayment,
  }));
  const everyResult = STRATEGIES.map(({ key }) =>
    simulatePayoff(inputs, settings.extraDebtPayment, key)
  );
  const order = (result: PayoffResult) => result.payoffs.map((payoff) => payoff.id).join();
  // One debt, or a highest rate that is also the smallest balance: the two
  // methods are the same plan, so show it once.
  const methodsAgree = order(everyResult[0]) === order(everyResult[1]);
  const strategies = methodsAgree
    ? [
        {
          ...STRATEGIES[0],
          label: "With your extra",
          why:
            inputs.length > 1
              ? "Your highest rate is also your smallest balance, so there's one best order."
              : "Your minimum plus the extra.",
        },
        STRATEGIES[2],
      ]
    : STRATEGIES;
  const results = methodsAgree ? [everyResult[0], everyResult[2]] : everyResult;

  async function call(url: string, method: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      await requestApi(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      track("plan_changed", { section: "debt" });
      router.refresh();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save that. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  function editRow(debt: PlanDebt, change: Partial<PlanDebt>) {
    setEdits((current) => ({
      ...current,
      [rowKey(debt)]: { ...current[rowKey(debt)], ...change },
    }));
  }

  /** Terms are saved once both are known; half a rate isn't useful to anyone. */
  function saveRow(debt: PlanDebt, change: Partial<PlanDebt>) {
    editRow(debt, change);
    const next = { ...debt, ...change };
    if (!canSave || next.aprPct === null || next.minPayment === null) return;
    const terms = { aprPct: next.aprPct, minPayment: next.minPayment };
    if (next.accountId) {
      void call("/api/settings/debts", "POST", {
        accountId: next.accountId,
        name: next.name,
        ...terms,
      });
    } else if (next.id) {
      void call(`/api/settings/debts/${next.id}`, "PATCH", { balance: next.balance, ...terms });
    }
  }

  async function addDebt() {
    if (!draft) return;
    if (!draft.name.trim() || !draft.balance || draft.apr === null || !draft.min) {
      setError("Fill in a name, balance, interest rate and minimum payment.");
      return;
    }
    const saved = await call("/api/settings/debts", "POST", {
      name: draft.name.trim(),
      balance: draft.balance,
      aprPct: draft.apr,
      minPayment: draft.min,
    });
    if (saved) {
      formSubmitted("debt");
      setDraft(null);
    }
  }

  return (
    <>
      <Panel
        title="What you owe"
        widget="plan.debts"
        flush
        actions={
          canSave ? (
            <Button
              size="sm"
              icon={<Plus size={11} />}
              data-track="debt.new"
              onClick={() => setDraft(EMPTY_DEBT)}
            >
              Add a debt
            </Button>
          ) : null
        }
      >
        {rows.length === 0 && !draft ? (
          <p className={styles.note} style={{ padding: 16 }}>
            No debts here. Linked cards and loans show up by themselves; add anything else by hand.
          </p>
        ) : null}
        {rows.map((debt) => (
          <div key={rowKey(debt)} className={styles.debtRow}>
            <div className={styles.debtName}>
              <strong>{debt.name}</strong>
              <span>{debt.accountId ? "Balance from your bank" : "Added by hand"}</span>
            </div>
            {debt.accountId ? (
              <div className={styles.debtBalance}>{formatCurrency(debt.balance)}</div>
            ) : (
              <NumberField
                label="Balance"
                labelFor={debt.name}
                prefix="$"
                step={50}
                value={debt.balance}
                onChange={(value) => editRow(debt, { balance: value ?? 0 })}
                onCommit={(value) => saveRow(debt, { balance: value ?? 0 })}
              />
            )}
            <NumberField
              label="Interest rate"
              labelFor={debt.name}
              suffix="%"
              step={0.01}
              max={100}
              optional
              placeholder="19.99"
              value={debt.aprPct}
              onChange={(value) => editRow(debt, { aprPct: value })}
              onCommit={(value) => saveRow(debt, { aprPct: value })}
            />
            <NumberField
              label="Minimum / month"
              labelFor={debt.name}
              prefix="$"
              step={5}
              optional
              placeholder="50"
              value={debt.minPayment}
              onChange={(value) => editRow(debt, { minPayment: value })}
              onCommit={(value) => saveRow(debt, { minPayment: value })}
            />
            <div className={styles.debtActions}>
              {debt.id && !debt.accountId && canSave ? (
                <IconButton
                  label={`Remove ${debt.name}`}
                  disabled={busy}
                  onClick={() => void call(`/api/settings/debts/${debt.id}`, "DELETE")}
                >
                  <Trash2 size={12} />
                </IconButton>
              ) : null}
            </div>
          </div>
        ))}
        {draft ? (
          <div className={styles.debtRow} data-form="debt">
            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor="new-debt-name">
                Name
              </label>
              <div className={styles.fieldBox}>
                <input
                  id="new-debt-name"
                  autoFocus
                  value={draft.name}
                  maxLength={80}
                  placeholder="Student loan"
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                />
              </div>
            </div>
            <NumberField
              label="Balance"
              prefix="$"
              step={50}
              optional
              value={draft.balance}
              onChange={(balance) => setDraft((d) => d && { ...d, balance })}
            />
            <NumberField
              label="Interest rate"
              suffix="%"
              step={0.01}
              max={100}
              optional
              value={draft.apr}
              onChange={(apr) => setDraft((d) => d && { ...d, apr })}
            />
            <NumberField
              label="Minimum / month"
              prefix="$"
              step={5}
              optional
              value={draft.min}
              onChange={(min) => setDraft((d) => d && { ...d, min })}
            />
            <div className={styles.debtActions}>
              <Button size="sm" variant="primary" disabled={busy} onClick={() => void addDebt()}>
                {busy ? "Adding…" : "Add"}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : null}
        {error ? (
          <p className="inline-error" role="alert" style={{ padding: "8px 16px" }}>
            {error}
          </p>
        ) : null}
      </Panel>

      {ready.length === 0 ? (
        rows.length > 0 ? (
          <p className={styles.note} style={{ marginBottom: 16 }}>
            Enter an interest rate and minimum payment to compare ways to pay it off. Both are on
            your statement.
          </p>
        ) : null
      ) : (
        <>
          <Panel title="Ways to pay it off">
            <div className={styles.fields}>
              <NumberField
                label="Extra each month"
                prefix="$"
                step={25}
                value={settings.extraDebtPayment}
                hint="On top of your minimums. Try a few amounts."
                onChange={(value) => onChange({ extraDebtPayment: value ?? 0 })}
                onCommit={(value) => onSave("debt", { extraDebtPayment: value ?? 0 })}
              />
            </div>
            <div className={styles.strategies}>
              {strategies.map(({ key, label, why, color }, index) => (
                <StrategyCard
                  key={key}
                  label={label}
                  why={why}
                  color={color}
                  result={results[index]}
                  baseline={results[results.length - 1]}
                />
              ))}
            </div>
            {missing.length > 0 ? (
              <p className={styles.note}>
                Not included yet: {missing.map((debt) => debt.name).join(", ")}. Add a rate and
                minimum payment above.
              </p>
            ) : null}
          </Panel>

          <Panel title="What you'd still owe">
            <div className={chartStyles.chartLegend}>
              {strategies.map((strategy) => (
                <span key={strategy.key} className={chartStyles.lgItem}>
                  <i className={chartStyles.lgSw} style={{ background: strategy.color }} />
                  {strategy.label}
                </span>
              ))}
            </div>
            <div className={styles.chart}>
              <OnScroll>
                <DebtChart
                  results={results}
                  series={strategies.map(({ key, label, color }) => ({ key, label, color }))}
                />
              </OnScroll>
            </div>
            <p className={styles.note}>Assumes fixed rates, fixed minimums, and no new charges.</p>
          </Panel>
        </>
      )}
    </>
  );
}

function StrategyCard({
  label,
  why,
  color,
  result,
  baseline,
}: {
  label: string;
  why: string;
  color: string;
  result: PayoffResult;
  baseline: PayoffResult;
}) {
  const saved = baseline.months === null ? null : baseline.totalInterest - result.totalInterest;
  return (
    <div className={styles.strategy} style={{ borderTopColor: color }}>
      <div className={styles.strategyName}>{label}</div>
      <div className={styles.strategyTime}>{formatMonths(result.months)}</div>
      <div className={styles.strategyLine}>
        {result.months === null
          ? "These payments don't cover the interest."
          : `${formatCurrency(result.totalInterest)} in interest`}
        {result !== baseline && saved !== null && saved > 1 ? (
          <span className="pos"> · saves {formatCurrency(saved)}</span>
        ) : null}
      </div>
      <p>{why}</p>
      {result.payoffs.length > 1 ? (
        <ol>
          {result.payoffs.map((payoff) => (
            <li key={payoff.id}>
              {payoff.name} <span>{formatMonths(payoff.month)}</span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

function rowKey(debt: { id: string | null; accountId: string | null }) {
  return debt.accountId ?? debt.id ?? "";
}
