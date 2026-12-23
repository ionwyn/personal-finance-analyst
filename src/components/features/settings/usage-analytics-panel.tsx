"use client";

import { useEffect, useState } from "react";

import { Panel, Switch } from "@/components/ui";
import { requestApi } from "@/lib/client-api";
import { setTrackingEnabled } from "@/lib/telemetry/client";
import { USAGE_RETENTION_DAYS, type WebVitalName } from "@/lib/telemetry/events";
import type { UsageSummary } from "@/lib/telemetry/usage";

import { ErrorLine } from "./settings-form";
import styles from "./settings.module.scss";

type UsageResponse = { summary: UsageSummary; sharedWithPostHog: boolean };

/** Google's "good" thresholds, and what each metric means in plain words. */
const VITALS: Record<WebVitalName, { label: string; good: number }> = {
  LCP: { label: "Main content shown", good: 2500 },
  INP: { label: "Response to a tap", good: 200 },
  CLS: { label: "Layout shift score", good: 0.1 },
  FCP: { label: "First content shown", good: 1800 },
  TTFB: { label: "Server response", good: 800 },
};

function formatVital(metric: WebVitalName, value: number) {
  if (metric === "CLS") return value.toFixed(2);
  return value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${Math.round(value)} ms`;
}

export function UsageAnalyticsPanel({
  initialEnabled,
  isDemo,
}: {
  initialEnabled: boolean;
  isDemo: boolean;
}) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [usage, setUsage] = useState<UsageResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isDemo) return;
    let cancelled = false;
    requestApi("/api/telemetry")
      .then((response) => response.json())
      .then((data: UsageResponse) => {
        if (!cancelled) setUsage(data);
      })
      .catch(() => {
        if (!cancelled) setError("Couldn't load usage history.");
      });
    return () => {
      cancelled = true;
    };
  }, [isDemo]);

  async function toggle(next: boolean) {
    setEnabled(next);
    setError(null);
    try {
      await requestApi("/api/settings/user-settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ usageAnalytics: next }),
      });
      setTrackingEnabled(next);
    } catch {
      setEnabled(!next);
      setError("Couldn't save that. Try again.");
    }
  }

  async function clearHistory() {
    setBusy(true);
    setError(null);
    try {
      await requestApi("/api/telemetry", { method: "DELETE" });
      setUsage((current) =>
        current
          ? {
              ...current,
              summary: {
                ...current.summary,
                totalEvents: 0,
                topPages: [],
                vitals: [],
                assistant: { asked: 0, up: 0, down: 0 },
              },
            }
          : current
      );
    } catch {
      setError("Couldn't clear the history. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const summary = usage?.summary;
  const hasHistory = Boolean(summary && summary.totalEvents > 0);

  return (
    <Panel title="Usage analytics" meta={enabled ? "ON" : "OFF"}>
      <div className={styles.row}>
        <div className={styles.rowLabel}>
          <div className={styles.rowTitle}>Record how the app is used</div>
          <div className={styles.rowDesc}>
            Pages opened, page speed, and which features get used.{" "}
            {usage?.sharedWithPostHog
              ? "Saved in your own database, with an anonymous copy sent to PostHog."
              : "Saved in your own database and sent nowhere else."}{" "}
            Never includes amounts, merchants, symbols, or anything you type. Deleted after{" "}
            {USAGE_RETENTION_DAYS} days.
          </div>
        </div>
        <div className={styles.rowControl}>
          <Switch isSelected={enabled} onChange={toggle}>
            {enabled ? "On" : "Off"}
          </Switch>
        </div>
      </div>

      {summary && hasHistory ? (
        <>
          <div className={styles.usageGrid}>
            <div>
              <div className={styles.usageHead}>Most visited · last {summary.days} days</div>
              <ul className={styles.usageList}>
                {summary.topPages.map((page) => (
                  <li key={page.path}>
                    <span>{page.path}</span>
                    <span>{page.views}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <div className={styles.usageHead}>Page speed · slower than 3 in 4 visits</div>
              <ul className={styles.usageList}>
                {summary.vitals.map((vital) => (
                  <li key={vital.metric}>
                    <span>{VITALS[vital.metric].label}</span>
                    <span className={vital.p75 <= VITALS[vital.metric].good ? "pos" : "neg"}>
                      {formatVital(vital.metric, vital.p75)}
                    </span>
                  </li>
                ))}
                {summary.assistant.asked > 0 ? (
                  <li>
                    <span>Assistant questions (helpful / not)</span>
                    <span>
                      {summary.assistant.asked} ({summary.assistant.up} / {summary.assistant.down})
                    </span>
                  </li>
                ) : null}
              </ul>
            </div>
          </div>
          <div className={styles.row}>
            <div className={styles.rowLabel}>
              <div className={styles.rowDesc}>{summary.totalEvents} events recorded.</div>
            </div>
            <div className={styles.rowControl}>
              <button className="btn btn-sm" type="button" disabled={busy} onClick={clearHistory}>
                {busy ? "Clearing…" : "Clear history"}
              </button>
            </div>
          </div>
        </>
      ) : null}
      <ErrorLine error={error} />
    </Panel>
  );
}
