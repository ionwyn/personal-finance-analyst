"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Trash2 } from "lucide-react";

import { Button, IconButton, Panel } from "@/components/ui";
import type { SettingsData } from "@/lib/cycles/getSettings";
import { formSubmitted } from "@/lib/telemetry/capture";

import { ErrorLine, INPUT_STYLE, LABEL_STYLE, postJSON } from "./settings-form";
import styles from "./settings.module.scss";

export function IncomeSourcesSection({ sources }: { sources: SettingsData["incomeSources"] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState({ label: "", matchPattern: "" });

  async function create() {
    if (!draft.label.trim() || !draft.matchPattern.trim()) {
      setError("Fill in both the name and the words.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await postJSON("/api/settings/income-sources", "POST", {
        label: draft.label.trim(),
        matchPattern: draft.matchPattern.trim(),
      });
      formSubmitted("income");
      setDraft({ label: "", matchPattern: "" });
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to add income source.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    try {
      await postJSON(`/api/settings/income-sources/${id}`, "DELETE", null);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to delete.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Income sources" meta={`${sources.length} total`}>
      <div style={{ fontSize: 13, color: "var(--text-3)", marginBottom: 10, lineHeight: 1.5 }}>
        Deposits your bank already marks as salary count as income. Add any others here, with words
        from how they show on your statement. Every deposit with those words then counts.
      </div>
      {sources.length === 0 ? (
        <div style={{ fontSize: 13, color: "var(--text-3)" }}>
          None added. Only deposits marked as salary count.
        </div>
      ) : (
        <table className="table stacks">
          <thead>
            <tr>
              <th>Name</th>
              <th>Words on your statement</th>
              <th style={{ width: 40 }}></th>
            </tr>
          </thead>
          <tbody>
            {sources.map((s) => (
              <tr key={s.id} className={s.active ? undefined : "t-quiet"}>
                <td>{s.label}</td>
                <td data-label="Words on your statement">{s.matchPattern}</td>
                <td>
                  <IconButton label={`Delete ${s.label}`} onClick={() => remove(s.id)}>
                    <Trash2 size={11} />
                  </IconButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div className={`${styles.addRow} ${styles.addRowIncome}`} data-form="income">
        <label style={LABEL_STYLE}>
          Name
          <input
            type="text"
            value={draft.label}
            onChange={(e) => setDraft({ ...draft, label: e.target.value })}
            placeholder="My job"
            style={INPUT_STYLE}
          />
        </label>
        <label style={LABEL_STYLE}>
          Words on your statement
          <input
            type="text"
            value={draft.matchPattern}
            onChange={(e) => setDraft({ ...draft, matchPattern: e.target.value })}
            placeholder="ACME PAYROLL"
            style={INPUT_STYLE}
          />
        </label>
        <Button variant="primary" size="sm" onClick={create} disabled={busy}>
          Add
        </Button>
      </div>
      <div style={{ marginTop: 8 }}>
        <ErrorLine error={error} />
      </div>
    </Panel>
  );
}
