"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Trash2 } from "lucide-react";

import { useMessages } from "@/components/actions/messages";
import { Button, IconButton, Panel } from "@/components/ui";
import type { SettingsData } from "@/lib/cycles/getSettings";
import type { Frequency } from "@/lib/cycles/types";
import { formatMoney } from "@/lib/format";

import { AddBill, BILL_FREQUENCY_WORDS } from "./add-bill";
import { ErrorLine, postJSON } from "./settings-form";
import styles from "./settings.module.scss";

type EditState = { nextDueDate: string; merchantPattern: string };

/** A Date (or serialized date) → YYYY-MM-DD for a <input type="date">. */
function toDateInput(value: Date | string | null | undefined): string {
  return value ? new Date(value).toISOString().slice(0, 10) : "";
}

const CELL_INPUT: React.CSSProperties = {
  background: "transparent",
  border: "1px solid transparent",
  color: "var(--text)",
  padding: "2px 4px",
  fontSize: 14,
  borderRadius: "var(--radius)",
  width: "100%",
  minWidth: 0,
};

const CELL_INPUT_FOCUS: React.CSSProperties = {
  ...CELL_INPUT,
  border: "1px solid var(--border)",
  background: "var(--surface)",
};

export function RecurringExpensesSection({
  expenses: saved,
}: {
  expenses: SettingsData["recurringExpenses"];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { removeWithUndo } = useMessages();
  /** Hidden while they can still be taken back. */
  const [removed, setRemoved] = useState<string[]>([]);
  const expenses = saved.filter((expense) => !removed.includes(expense.id));
  const [localEdits, setLocalEdits] = useState<Record<string, Partial<EditState>>>({});
  const edits: Record<string, EditState> = Object.fromEntries(
    expenses.map((e) => [
      e.id,
      {
        nextDueDate: localEdits[e.id]?.nextDueDate ?? toDateInput(e.nextDueDate),
        merchantPattern: localEdits[e.id]?.merchantPattern ?? e.merchantPattern ?? "",
      },
    ])
  );
  const [focusedCell, setFocusedCell] = useState<string | null>(null);

  async function saveEdit(id: string, field: keyof EditState) {
    const expense = expenses.find((e) => e.id === id);
    if (!expense) return;
    const value = edits[id]?.[field] ?? "";
    const original =
      field === "nextDueDate" ? toDateInput(expense.nextDueDate) : (expense.merchantPattern ?? "");
    if (value === original) return;
    try {
      await postJSON(`/api/settings/recurring-expenses/${id}`, "PATCH", {
        [field]: field === "nextDueDate" ? value || null : value.trim() || null,
      });
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save.");
    }
  }

  function remove({ id, name }: { id: string; name: string }) {
    setRemoved((ids) => [...ids, id]);
    removeWithUndo({
      text: `${name} deleted`,
      url: `/api/settings/recurring-expenses/${id}`,
      restore: () => setRemoved((ids) => ids.filter((other) => other !== id)),
    });
  }

  async function toggleActive(id: string, active: boolean) {
    setBusy(true);
    try {
      await postJSON(`/api/settings/recurring-expenses/${id}`, "PATCH", { active: !active });
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to toggle.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Bills" meta={`${expenses.length} total`}>
      {expenses.length === 0 ? (
        <div style={{ fontSize: 13, color: "var(--text-3)" }}>
          None yet. Add rent, subscriptions and other regular bills, and the app sets money aside
          for them each cycle.
        </div>
      ) : (
        <table className={`table stacks ${styles.bills}`}>
          <thead>
            <tr>
              <th>Name</th>
              <th title="How the app recognises that the bill was paid">Words on your statement</th>
              <th
                style={{ width: 130 }}
                title="Money for the bill is set aside bit by bit until this date"
              >
                Next due
              </th>
              <th>Frequency</th>
              <th className="num">Amount</th>
              <th className="num">Set aside each cycle</th>
              <th style={{ width: 100 }}>Status</th>
              <th style={{ width: 40 }}></th>
            </tr>
          </thead>
          <tbody>
            {expenses.map((e) => {
              const cellKey = (field: string) => `${e.id}:${field}`;
              return (
                <tr key={e.id}>
                  <td style={e.active ? undefined : { color: "var(--text-3)" }}>{e.name}</td>
                  <td data-label="Words on your statement" style={{ minWidth: 100 }}>
                    <input
                      style={focusedCell === cellKey("pattern") ? CELL_INPUT_FOCUS : CELL_INPUT}
                      value={edits[e.id]?.merchantPattern ?? ""}
                      placeholder="—"
                      aria-label={`Words on your statement for ${e.name}`}
                      onFocus={() => setFocusedCell(cellKey("pattern"))}
                      onChange={(ev) =>
                        setLocalEdits((prev) => ({
                          ...prev,
                          [e.id]: { ...prev[e.id], merchantPattern: ev.target.value },
                        }))
                      }
                      onBlur={() => {
                        setFocusedCell(null);
                        saveEdit(e.id, "merchantPattern");
                      }}
                    />
                  </td>
                  <td data-label="Next due">
                    <input
                      type="date"
                      aria-label={`Next due date of ${e.name}`}
                      style={focusedCell === cellKey("due") ? CELL_INPUT_FOCUS : CELL_INPUT}
                      value={edits[e.id]?.nextDueDate ?? ""}
                      onFocus={() => setFocusedCell(cellKey("due"))}
                      onChange={(ev) =>
                        setLocalEdits((prev) => ({
                          ...prev,
                          [e.id]: { ...prev[e.id], nextDueDate: ev.target.value },
                        }))
                      }
                      onBlur={() => {
                        setFocusedCell(null);
                        saveEdit(e.id, "nextDueDate");
                      }}
                    />
                  </td>
                  <td data-label="Frequency">
                    {BILL_FREQUENCY_WORDS[e.frequency as Frequency] ?? e.frequency}
                  </td>
                  <td className="num" data-label="Amount">
                    {formatMoney(e.amount)}
                  </td>
                  <td className="num" data-label="Set aside each cycle">
                    {formatMoney(e.accrualPerCycle)}
                  </td>
                  <td data-label="Status">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      onClick={() => toggleActive(e.id, e.active)}
                    >
                      {e.active ? "Active" : "Paused"}
                    </Button>
                  </td>
                  <td>
                    <IconButton
                      label={`Delete ${e.name}`}
                      disabled={busy}
                      onClick={() => remove(e)}
                    >
                      <Trash2 size={11} />
                    </IconButton>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <AddBill />
      <div style={{ marginTop: 8 }}>
        <ErrorLine error={error} />
      </div>
    </Panel>
  );
}
