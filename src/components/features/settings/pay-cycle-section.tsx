"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button, Panel } from "@/components/ui";
import type { SettingsData } from "@/lib/cycles/getSettings";
import { isPaidByDate, payRuleFrom, toPayFrequency } from "@/lib/cycles/pay-rule";
import { formSubmitted } from "@/lib/telemetry/capture";

import { type Payday, PaydayFields, paydayProblem } from "./payday-fields";
import {
  ErrorLine,
  HINT_STYLE,
  LABEL_STYLE,
  NUMBER_INPUT_STYLE,
  postJSON,
  toDateInput,
} from "./settings-form";
import styles from "./settings.module.scss";

export function PayCycleSection({
  settings,
  today,
}: {
  settings: SettingsData["settings"];
  today: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [payday, setPayday] = useState<Payday>(() => {
    const rule = payRuleFrom(settings);
    return {
      payFrequency: toPayFrequency(settings.payFrequency),
      lastPaycheckDate: toDateInput(settings.lastPaycheckDate) || null,
      payDays: "days" in rule ? rule.days : [],
      payWeekendRule: "weekend" in rule ? rule.weekend : "before",
    };
  });
  const [form, setForm] = useState({
    defaultFixedSavings:
      settings.defaultFixedSavings != null ? String(settings.defaultFixedSavings) : "",
    sweepBuffer: String(settings.sweepBuffer ?? 100),
    ccPaymentDayOfMonth:
      settings.ccPaymentDayOfMonth != null ? String(settings.ccPaymentDayOfMonth) : "",
  });

  async function save() {
    const problem = paydayProblem(payday);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await postJSON("/api/settings/user-settings", "PATCH", {
        ...payday,
        // The date only matters for weekly and every two weeks, so an old one stays put.
        lastPaycheckDate: isPaidByDate(payday.payFrequency) ? undefined : payday.lastPaycheckDate,
        defaultFixedSavings: form.defaultFixedSavings ? Number(form.defaultFixedSavings) : null,
        sweepBuffer: form.sweepBuffer ? Number(form.sweepBuffer) : 100,
        ccPaymentDayOfMonth: form.ccPaymentDayOfMonth ? Number(form.ccPaymentDayOfMonth) : null,
      });
      formSubmitted("pay-cycle");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="When you're paid">
      <div data-form="pay-cycle">
        <PaydayFields value={payday} today={today} onChange={setPayday} />

        <div className={styles.payCycleFields} style={{ marginTop: 18 }}>
          <label style={LABEL_STYLE}>
            Saved automatically each payday
            <input
              type="number"
              step="50"
              value={form.defaultFixedSavings}
              onChange={(e) => setForm({ ...form, defaultFixedSavings: e.target.value })}
              placeholder="e.g. 600"
              style={NUMBER_INPUT_STYLE}
            />
          </label>
          <label style={LABEL_STYLE}>
            Safety buffer
            <input
              type="number"
              step="50"
              value={form.sweepBuffer}
              onChange={(e) => setForm({ ...form, sweepBuffer: e.target.value })}
              style={NUMBER_INPUT_STYLE}
            />
          </label>
          <label style={LABEL_STYLE}>
            Credit card payment day of month
            <input
              type="number"
              min={1}
              max={31}
              value={form.ccPaymentDayOfMonth}
              onChange={(e) => setForm({ ...form, ccPaymentDayOfMonth: e.target.value })}
              placeholder="e.g. 31"
              style={NUMBER_INPUT_STYLE}
            />
          </label>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 14 }}>
          <Button variant="primary" onClick={save} disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </Button>
          <ErrorLine error={error} />
        </div>
        <p style={{ ...HINT_STYLE, marginTop: 12 }}>
          If your paydays change, past pay cycles are redrawn to match. Bills you marked as paid and
          savings you noted move with their dates.
        </p>
      </div>
    </Panel>
  );
}
