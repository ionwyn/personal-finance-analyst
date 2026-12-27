"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui";
import { FREQUENCIES, type Frequency } from "@/lib/cycles/types";
import { formSubmitted } from "@/lib/telemetry/capture";

import { ErrorLine, INPUT_STYLE, LABEL_STYLE, NUMBER_INPUT_STYLE, postJSON } from "./settings-form";
import styles from "./settings.module.scss";

export const BILL_FREQUENCY_WORDS: Record<Frequency, string> = {
  weekly: "Every week",
  biweekly: "Every two weeks",
  monthly: "Every month",
  annual: "Every year",
};

const EMPTY = {
  name: "",
  merchantPattern: "",
  amount: "",
  frequency: "monthly" as Frequency,
  nextDueDate: "",
};

/** One row for adding a bill, in Settings and in the setup guide. */
export function AddBill() {
  const router = useRouter();
  const [draft, setDraft] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add() {
    if (!draft.name.trim() || !(Number(draft.amount) > 0)) {
      setError("A bill needs a name and an amount.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await postJSON("/api/settings/recurring-expenses", "POST", {
        name: draft.name.trim(),
        merchantPattern: draft.merchantPattern.trim() || null,
        amount: Number(draft.amount),
        frequency: draft.frequency,
        nextDueDate: draft.nextDueDate || null,
        confirmed: true,
      });
      formSubmitted("recurring-expense");
      setDraft(EMPTY);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't add it. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className={`${styles.addRow} ${styles.addRowRecurring}`} data-form="recurring-expense">
        <label style={LABEL_STYLE}>
          Name
          <input
            type="text"
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            placeholder="Rent"
            style={INPUT_STYLE}
          />
        </label>
        <label style={LABEL_STYLE}>
          Words on your statement
          <input
            type="text"
            value={draft.merchantPattern}
            onChange={(e) => setDraft({ ...draft, merchantPattern: e.target.value })}
            placeholder="LANDLORD"
            style={INPUT_STYLE}
          />
        </label>
        <label style={LABEL_STYLE}>
          Amount
          <input
            type="number"
            step="0.01"
            min="0"
            value={draft.amount}
            onChange={(e) => setDraft({ ...draft, amount: e.target.value })}
            style={NUMBER_INPUT_STYLE}
          />
        </label>
        <label style={LABEL_STYLE}>
          How often
          <select
            value={draft.frequency}
            onChange={(e) => setDraft({ ...draft, frequency: e.target.value as Frequency })}
            style={INPUT_STYLE}
          >
            {FREQUENCIES.map((frequency) => (
              <option key={frequency} value={frequency}>
                {BILL_FREQUENCY_WORDS[frequency]}
              </option>
            ))}
          </select>
        </label>
        <label style={LABEL_STYLE}>
          Next due
          <input
            type="date"
            value={draft.nextDueDate}
            onChange={(e) => setDraft({ ...draft, nextDueDate: e.target.value })}
            style={INPUT_STYLE}
          />
        </label>
        <Button variant="primary" size="sm" onClick={add} disabled={busy}>
          Add
        </Button>
      </div>
      <div style={{ marginTop: 8 }}>
        <ErrorLine error={error} />
      </div>
    </>
  );
}
