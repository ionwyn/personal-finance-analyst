"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Trash2 } from "lucide-react";

import { Button, IconButton, Panel } from "@/components/ui";
import type { SettingsData } from "@/lib/cycles/getSettings";
import { formSubmitted } from "@/lib/telemetry/capture";

import { ErrorLine, INPUT_STYLE, LABEL_STYLE, postJSON } from "./settings-form";
import styles from "./settings.module.scss";

export function SettlementPatternsSection({
  patterns,
}: {
  patterns: SettingsData["settlementPatterns"];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState({ label: "", matchPattern: "" });

  async function create() {
    if (!draft.label.trim() || !draft.matchPattern.trim()) {
      setError("Label and match pattern are required.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await postJSON("/api/settings/settlement-patterns", "POST", {
        label: draft.label.trim(),
        matchPattern: draft.matchPattern.trim(),
      });
      formSubmitted("settlement-pattern");
      setDraft({ label: "", matchPattern: "" });
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to create pattern.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    try {
      await postJSON(`/api/settings/settlement-patterns/${id}`, "DELETE", null);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to delete.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Payments that aren't spending" meta={`${patterns.length} total`}>
      <div style={{ fontSize: 12, color: "var(--text-3)", marginBottom: 10, lineHeight: 1.5 }}>
        Paying off a card isn&rsquo;t spending, because the purchases already counted. Most card
        payments are recognised on their own. For one that isn&rsquo;t, add words from how it shows
        on your statement, such as <span className="mono">AMEX PAYMENT</span>.
      </div>
      {patterns.length === 0 ? (
        <div style={{ fontSize: 12, color: "var(--text-3)" }}>None added.</div>
      ) : (
        <table className="table" style={{ width: "100%" }}>
          <thead>
            <tr>
              <th>Label</th>
              <th>Words on your statement</th>
              <th style={{ width: 40 }}></th>
            </tr>
          </thead>
          <tbody>
            {patterns.map((p) => (
              <tr key={p.id}>
                <td>{p.label}</td>
                <td className="mono">{p.matchPattern}</td>
                <td>
                  <IconButton label="Delete" onClick={() => remove(p.id)}>
                    <Trash2 size={11} />
                  </IconButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div className={`${styles.addRow} ${styles.addRowSettlement}`} data-form="settlement-pattern">
        <label style={LABEL_STYLE}>
          Name
          <input
            type="text"
            value={draft.label}
            onChange={(e) => setDraft({ ...draft, label: e.target.value })}
            placeholder="Amex payment"
            style={INPUT_STYLE}
          />
        </label>
        <label style={LABEL_STYLE}>
          Words on your statement
          <input
            type="text"
            value={draft.matchPattern}
            onChange={(e) => setDraft({ ...draft, matchPattern: e.target.value })}
            placeholder="AMEX PAYMENT"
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
