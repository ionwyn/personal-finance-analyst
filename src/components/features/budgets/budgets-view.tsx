"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";

import { CategoryIcon } from "@/components/shared/category-icon";
import { Button, DateRangePicker, IconButton, PageHeader, Panel } from "@/components/ui";
import { formatCurrency, formatMoney, formatUtcDate } from "@/lib/format";
import { formSubmitted } from "@/lib/telemetry/capture";
import type { BudgetGoalData, BudgetProgress, GoalProgress } from "@/lib/budgets/getBudgetGoalData";

import styles from "./budgets.module.scss";
import { GoalIdeas } from "./goal-ideas";

/** Goals are mostly whole amounts, and then the cents only take up room. */
const inFull = (amount: number) =>
  formatMoney(amount, { digits: Number.isInteger(amount) ? 0 : 2 });

async function api(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: body == null ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    let message = `Request failed with ${res.status}`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      // ignore
    }
    throw new Error(message);
  }
}

type GoalDraft = {
  id: string | null;
  name: string;
  target: string;
  from: string;
  to: string;
  destinationId: string;
  manualAmount: string;
};

const emptyGoal: GoalDraft = {
  id: null,
  name: "",
  target: "",
  from: "",
  to: "",
  destinationId: "",
  manualAmount: "",
};

function CapRow({
  b,
  warnPct,
  busy,
  canEdit,
  onSave,
  onRemove,
}: {
  b: BudgetProgress;
  warnPct: number;
  busy: boolean;
  canEdit: boolean;
  onSave: (amount: number) => void;
  onRemove: () => void;
}) {
  // Over budget, the whole bar is what was spent, and the striped end is the part over it.
  const scale = b.pct > 100 ? 100 / b.pct : 1;
  const fillPct = Math.min(b.pct, 100) * scale;
  const overPct = 100 - fillPct;
  const fillColor =
    b.status === "over" ? "var(--neg)" : b.status === "warn" ? "var(--warn)" : b.color;

  return (
    <div className={styles.capRow}>
      <div className={styles.capRowHead}>
        <CategoryIcon category={b.categoryPrimary} />
        <span className={styles.capName}>{b.categoryLabel}</span>
        <span className={styles.capSpent}>
          {formatCurrency(b.spent)}
          <span className={styles.of}>
            {"/ "}
            {canEdit ? <CapAmount budget={b} busy={busy} onSave={onSave} /> : formatCurrency(b.cap)}
          </span>
        </span>
        <div className={styles.capControls}>
          {b.status === "over" ? (
            <span className={`${styles.badge} ${styles.badgeOver}`}>Over</span>
          ) : null}
          {b.status === "warn" ? (
            <span className={`${styles.badge} ${styles.badgeWarn}`}>Warn</span>
          ) : null}
          {canEdit ? (
            <IconButton label="Remove budget" data-track="budget.remove" onClick={onRemove}>
              <Trash2 size={11} />
            </IconButton>
          ) : null}
        </div>
      </div>
      <div className={styles.capBar}>
        <div
          className={styles.capBarFill}
          style={{ width: `${fillPct}%`, background: fillColor }}
        />
        {b.pct > 100 ? (
          <div
            className={styles.capBarOver}
            style={{ left: `${fillPct}%`, width: `${overPct}%` }}
          />
        ) : null}
        {warnPct > 0 && warnPct < 100 ? (
          <div
            className={styles.capBarMark}
            style={{ left: `${warnPct * scale}%` }}
            title={`warn ${warnPct}%`}
          />
        ) : null}
      </div>
    </div>
  );
}

function GoalCard({
  g,
  canEdit,
  onEdit,
  onRemove,
}: {
  g: GoalProgress;
  canEdit: boolean;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const range =
    g.startDate || g.targetDate
      ? `${g.startDate ? formatUtcDate(g.startDate) : "—"} → ${g.targetDate ? formatUtcDate(g.targetDate) : "—"}`
      : "No timeframe";
  return (
    <div className={styles.goalCard}>
      <div className={styles.goalHead}>
        <div>
          <div className={styles.goalName}>{g.name}</div>
          <div className={styles.goalDest}>
            {g.destinationLabel ?? "Not tied to an account"}
            {g.sharedWith.length > 0 ? ` · shared with ${g.sharedWith.join(", ")}` : null}
          </div>
        </div>
        {canEdit ? (
          <div className={styles.goalActions}>
            <IconButton label="Edit goal" data-track="goal.edit" onClick={onEdit}>
              <Pencil size={11} />
            </IconButton>
            <IconButton label="Delete goal" onClick={onRemove}>
              <Trash2 size={11} />
            </IconButton>
          </div>
        ) : null}
      </div>
      <div className={styles.goalAmts}>
        <span className={styles.goalCurrent}>{inFull(g.saved)}</span>
        <span className={styles.goalTarget}>/ {inFull(g.target)}</span>
        <span className={styles.goalPct}>{Math.round(g.pct)}%</span>
      </div>
      <div className={styles.goalBar}>
        <div
          className={styles.goalBarFill}
          style={{ width: `${g.pct}%`, background: g.reached ? "var(--pos)" : g.color }}
        />
      </div>
      <div className={styles.goalFoot}>
        <span className={styles.goalCond}>Timeframe</span>
        <span className={styles.goalEta}>{range}</span>
      </div>
    </div>
  );
}

/** The monthly limit: text, and a field once it's clicked. */
function CapAmount({
  budget,
  busy,
  onSave,
}: {
  budget: BudgetProgress;
  busy: boolean;
  onSave: (amount: number) => void;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [text, setText] = useState("");
  const button = useRef<HTMLButtonElement>(null);
  const isCancelled = useRef(false);

  if (!isEditing) {
    return (
      <button
        ref={button}
        type="button"
        className={styles.capAmount}
        data-track="budget.edit"
        disabled={busy}
        aria-label={`Change the ${budget.categoryLabel} limit, now ${formatCurrency(budget.cap)}`}
        title="Change the limit"
        onClick={() => {
          isCancelled.current = false;
          setText(String(budget.cap));
          setIsEditing(true);
        }}
      >
        {formatCurrency(budget.cap)}
      </button>
    );
  }

  const finish = () => {
    setIsEditing(false);
    const amount = Number(text);
    if (!isCancelled.current && amount > 0 && amount !== budget.cap) onSave(amount);
  };

  return (
    <input
      autoFocus
      type="number"
      min={0}
      step={25}
      value={text}
      aria-label={`${budget.categoryLabel} monthly limit`}
      className={styles.capInput}
      onChange={(event) => setText(event.target.value)}
      onFocus={(event) => event.target.select()}
      onBlur={finish}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== "Escape") return;
        isCancelled.current = event.key === "Escape";
        // Leaving the field saves it. The focus goes back to the amount.
        event.currentTarget.blur();
        requestAnimationFrame(() => button.current?.focus());
      }}
    />
  );
}

export function BudgetsView({ data, canEdit }: { data: BudgetGoalData; canEdit: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [newCat, setNewCat] = useState("");
  const [newCap, setNewCap] = useState("");
  const [goal, setGoal] = useState<GoalDraft | null>(null);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  function addBudget() {
    if (!newCat || !newCap) {
      setError("Pick a category and a monthly cap.");
      return;
    }
    void run(async () => {
      await api("/api/settings/budgets", "POST", {
        categoryPrimary: newCat,
        amount: Number(newCap),
      });
      formSubmitted("budget");
      setNewCat("");
      setNewCap("");
    });
  }

  function saveGoal() {
    if (!goal) return;
    if (!goal.name.trim() || !goal.target) {
      setError("A goal needs a name and a target amount.");
      return;
    }
    const isManual = !goal.destinationId;
    const payload = {
      name: goal.name.trim(),
      targetAmount: Number(goal.target),
      startDate: goal.from || null,
      targetDate: goal.to || null,
      savingsDestinationId: goal.destinationId || null,
      ...(isManual ? { manualAmount: goal.manualAmount ? Number(goal.manualAmount) : 0 } : {}),
    };
    void run(async () => {
      if (goal.id) {
        await api(`/api/settings/savings-goals/${goal.id}`, "PATCH", payload);
      } else {
        await api("/api/settings/savings-goals", "POST", payload);
      }
      formSubmitted("goal");
      setGoal(null);
    });
  }

  return (
    <div>
      <PageHeader
        title="Budgets & Goals"
        subtitle={`Category caps for ${data.monthLabel} · savings targets`}
        actions={
          canEdit ? (
            <Link href="/app/settings?s=budgets" className="btn btn-sm">
              Alert thresholds
            </Link>
          ) : null
        }
      />

      <div className={styles.grid2}>
        <Panel
          title="Category caps"
          widget="budgets.caps"
          meta={`${data.budgets.length} budgeted · per month`}
          bodyStyle={{ padding: 0 }}
        >
          {data.budgets.length === 0 ? (
            <div className={styles.empty}>
              No category caps yet{canEdit ? " — add one below" : null}.
            </div>
          ) : (
            <div className={styles.capsList}>
              {data.budgets.map((b) => (
                <CapRow
                  key={b.id}
                  b={b}
                  warnPct={data.warnPct}
                  busy={busy}
                  canEdit={canEdit}
                  onSave={(amount) => {
                    void run(() => api(`/api/settings/budgets/${b.id}`, "PATCH", { amount }));
                  }}
                  onRemove={() => {
                    void run(() => api(`/api/settings/budgets/${b.id}`, "DELETE"));
                  }}
                />
              ))}
            </div>
          )}
          {canEdit ? (
            <div className={styles.addRow} data-form="budget">
              <label className={styles.field}>
                Category
                <select
                  className={styles.select}
                  value={newCat}
                  disabled={busy || data.availableCategories.length === 0}
                  onChange={(e) => setNewCat(e.target.value)}
                >
                  <option value="">
                    {data.availableCategories.length
                      ? "Select a category…"
                      : "All categories budgeted"}
                  </option>
                  {data.availableCategories.map((c) => (
                    <option key={c.raw} value={c.raw}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.field}>
                Monthly cap
                <input
                  type="number"
                  min={0}
                  step={25}
                  className={`${styles.input} ${styles.inputNum}`}
                  style={{ width: 110 }}
                  placeholder="500"
                  value={newCap}
                  onChange={(e) => setNewCap(e.target.value)}
                />
              </label>
              <Button
                variant="primary"
                size="sm"
                data-track="budget.add"
                onClick={addBudget}
                disabled={busy}
                icon={<Plus size={11} />}
              >
                Add cap
              </Button>
            </div>
          ) : null}
        </Panel>

        <Panel
          title="Savings goals"
          widget="budgets.goals"
          meta={`${data.goals.length} active`}
          actions={
            canEdit ? (
              <Button
                size="sm"
                data-track={goal ? undefined : "goal.new"}
                onClick={() => setGoal(goal ? null : { ...emptyGoal })}
                icon={goal ? <X size={11} /> : <Plus size={11} />}
              >
                {goal ? "Close" : "New goal"}
              </Button>
            ) : undefined
          }
          bodyStyle={{ padding: 0 }}
        >
          {data.goals.length === 0 ? (
            <div className={styles.empty}>
              No savings goals yet. Link one to a savings destination to track progress
              automatically.
            </div>
          ) : (
            <div className={styles.goalsGrid}>
              {data.goals.map((g) => (
                <GoalCard
                  key={g.id}
                  g={g}
                  canEdit={canEdit}
                  onEdit={() =>
                    setGoal({
                      id: g.id,
                      name: g.name,
                      target: String(g.target),
                      from: g.startDate ? g.startDate.slice(0, 10) : "",
                      to: g.targetDate ? g.targetDate.slice(0, 10) : "",
                      destinationId: g.savingsDestinationId ?? "",
                      manualAmount: g.tracked ? "" : String(g.manualAmount),
                    })
                  }
                  onRemove={() => {
                    void run(() => api(`/api/settings/savings-goals/${g.id}`, "DELETE"));
                  }}
                />
              ))}
            </div>
          )}

          {goal ? (
            <div className={styles.goalForm} data-form="goal">
              {goal.id ? null : <GoalIdeas onPick={(name) => setGoal({ ...goal, name })} />}
              <div className={styles.goalFormRow}>
                <label className={styles.field} style={{ flex: "2 1 200px" }}>
                  Name
                  <input
                    className={styles.input}
                    value={goal.name}
                    placeholder="Emergency fund"
                    onChange={(e) => setGoal({ ...goal, name: e.target.value })}
                  />
                </label>
                <label className={styles.field} style={{ flex: "1 1 120px" }}>
                  Target
                  <input
                    type="number"
                    min={0}
                    step={100}
                    className={`${styles.input} ${styles.inputNum}`}
                    value={goal.target}
                    placeholder="10000"
                    onChange={(e) => setGoal({ ...goal, target: e.target.value })}
                  />
                </label>
              </div>
              <div className={styles.goalFormRow}>
                <label className={styles.field}>
                  Start → target date
                  <DateRangePicker
                    from={goal.from}
                    to={goal.to}
                    onChange={(from, to) => setGoal({ ...goal, from, to })}
                  />
                </label>
                <label className={styles.field} style={{ flex: "1 1 180px" }}>
                  Tracks destination
                  <select
                    className={styles.select}
                    value={goal.destinationId}
                    onChange={(e) => setGoal({ ...goal, destinationId: e.target.value })}
                  >
                    <option value="">Manual (no auto-tracking)</option>
                    {data.destinations.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {!goal.destinationId ? (
                <div className={styles.goalFormRow}>
                  <label className={styles.field} style={{ flex: "1 1 160px" }}>
                    Saved so far
                    <input
                      type="number"
                      min={0}
                      step={100}
                      className={`${styles.input} ${styles.inputNum}`}
                      value={goal.manualAmount}
                      placeholder="0"
                      onChange={(e) => setGoal({ ...goal, manualAmount: e.target.value })}
                    />
                  </label>
                </div>
              ) : null}
              <div className={styles.formActions}>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={saveGoal}
                  disabled={busy}
                  icon={<Check size={11} />}
                >
                  {goal.id ? "Save goal" : "Add goal"}
                </Button>
                <Button size="sm" onClick={() => setGoal(null)} disabled={busy}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : null}
        </Panel>
      </div>

      {error ? (
        <div style={{ marginTop: 12 }}>
          <span className="inline-error">{error}</span>
        </div>
      ) : null}
    </div>
  );
}
