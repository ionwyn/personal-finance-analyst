"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Trash2 } from "lucide-react";

import { Button, IconButton, Panel } from "@/components/ui";
import type { SettingsData } from "@/lib/cycles/getSettings";
import { formSubmitted } from "@/lib/telemetry/capture";

import { ErrorLine, INPUT_STYLE, LABEL_STYLE, postJSON } from "./settings-form";
import styles from "./settings.module.scss";

export function SavingsDestinationsSection({
  destinations,
}: {
  destinations: SettingsData["savingsDestinations"];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState({ accountName: "", matchPattern: "", label: "" });

  async function create() {
    if (!draft.accountName.trim() || !draft.matchPattern.trim()) {
      setError("Account name and match pattern are required.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await postJSON("/api/settings/savings-destinations", "POST", {
        accountName: draft.accountName.trim(),
        matchPattern: draft.matchPattern.trim(),
        label: draft.label.trim() || null,
      });
      formSubmitted("savings-destination");
      setDraft({ accountName: "", matchPattern: "", label: "" });
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to create destination.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    try {
      await postJSON(`/api/settings/savings-destinations/${id}`, "DELETE", null);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to delete.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Where you save" meta={`${destinations.length} total`}>
      <div style={{ fontSize: 13, color: "var(--text-3)", marginBottom: 10, lineHeight: 1.5 }}>
        Money sent to these places counts as saved, not spent. Add words from how the transfer shows
        on your statement. <span>WEALTHSIMPLE</span>, for example, matches &quot;EFT TO WEALTHSIMPLE
        1234&quot;.
      </div>
      {destinations.length === 0 ? (
        <div style={{ fontSize: 13, color: "var(--text-3)" }}>None added.</div>
      ) : (
        <table className="table stacks">
          <thead>
            <tr>
              <th>Account</th>
              <th>Words on your statement</th>
              <th>Label</th>
              <th style={{ width: 40 }}></th>
            </tr>
          </thead>
          <tbody>
            {destinations.map((d) => (
              <tr key={d.id}>
                <td>{d.accountName}</td>
                <td data-label="Words on your statement">{d.matchPattern}</td>
                <td data-label="Label">{d.label ?? "—"}</td>
                <td>
                  <IconButton label={`Delete ${d.accountName}`} onClick={() => remove(d.id)}>
                    <Trash2 size={11} />
                  </IconButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div className={`${styles.addRow} ${styles.addRowSavings}`} data-form="savings-destination">
        <label style={LABEL_STYLE}>
          Account name
          <input
            type="text"
            value={draft.accountName}
            onChange={(e) => setDraft({ ...draft, accountName: e.target.value })}
            placeholder="Wealthsimple TFSA"
            style={INPUT_STYLE}
          />
        </label>
        <label style={LABEL_STYLE}>
          Words on your statement
          <input
            type="text"
            value={draft.matchPattern}
            onChange={(e) => setDraft({ ...draft, matchPattern: e.target.value })}
            placeholder="WEALTHSIMPLE"
            style={INPUT_STYLE}
          />
        </label>
        <label style={LABEL_STYLE}>
          Label
          <input
            type="text"
            value={draft.label}
            onChange={(e) => setDraft({ ...draft, label: e.target.value })}
            placeholder="investing"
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
