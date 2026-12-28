"use client";

import { Download } from "lucide-react";
import { useEffect, useState } from "react";

import { useMessages } from "@/components/actions/messages";
import { describeRecipients, useTelemetry } from "@/components/telemetry/telemetry-provider";
import { Panel, Switch } from "@/components/ui";
import { requestApi } from "@/lib/client-api";
import { dropQueue } from "@/lib/telemetry/client";
import {
  USAGE_EVENT_INFO,
  USAGE_RETENTION_DAYS,
  type WebVitalName,
} from "@/lib/telemetry/contract/events";
import type { UsageSummary } from "@/lib/telemetry/usage";

import { ErrorLine } from "./settings-form";
import styles from "./settings.module.scss";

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

export function UsageAnalyticsPanel() {
  const { ask } = useMessages();
  const { enabled, recipients, decide } = useTelemetry();
  const [summary, setSummary] = useState<UsageSummary | null>(null);
  const [erasures, setErasures] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Loads again after a deletion.
  useEffect(() => {
    let cancelled = false;
    requestApi("/api/telemetry")
      .then((response) => response.json())
      .then((data: UsageSummary) => {
        if (!cancelled) setSummary(data);
      })
      .catch(() => {
        if (!cancelled) setError("Couldn't load your usage history.");
      });
    return () => {
      cancelled = true;
    };
  }, [erasures]);

  async function run(work: () => Promise<unknown>, failure: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  const toggle = (next: boolean) =>
    run(
      () => decide(next, "settings"),
      `Couldn't save that. Tracking is still ${next ? "off" : "on"}. Try again.`
    );

  async function erase() {
    const text = [
      "This can't be undone.",
      summary?.olderWorkspaceEvents
        ? "It includes older records that belong to everyone in this workspace."
        : null,
      enabled ? "Tracking stays on. To stop it, turn it off as well." : null,
    ];
    const sure = await ask({
      title: "Delete everything recorded about how you use the app?",
      text: text.filter((line) => line !== null),
      yes: "Delete",
      danger: true,
    });
    if (!sure) return;
    void run(async () => {
      dropQueue();
      await requestApi("/api/telemetry", { method: "DELETE" });
      setErasures((count) => count + 1);
    }, "Couldn't delete it. Try again.");
  }

  const older = summary?.olderWorkspaceEvents ?? 0;
  const stored = (summary?.totalEvents ?? 0) + older;

  return (
    <Panel title="Usage tracking" meta={enabled ? "ON" : "OFF"}>
      <div className={styles.row}>
        <div className={styles.rowLabel}>
          <div className={styles.rowTitle}>Record how I use the app</div>
          <div className={styles.rowDesc}>
            Off unless you turn it on, and only for you, even if you share this workspace.{" "}
            {describeRecipients(recipients)} Deleted there after {USAGE_RETENTION_DAYS} days.
          </div>
        </div>
        <div className={styles.rowControl}>
          <Switch isSelected={enabled} onChange={toggle}>
            {enabled ? "On" : "Off"}
          </Switch>
        </div>
      </div>

      <details className={styles.usageDetails}>
        <summary>Exactly what&rsquo;s recorded</summary>
        <ul>
          {Object.entries(USAGE_EVENT_INFO).map(([name, description]) => (
            <li key={name}>{description}</li>
          ))}
        </ul>
        <p>
          Each record also has the time, the kind of page you were on, whether you used a phone,
          tablet or computer, and two random IDs: one for you and one for the visit. Amounts,
          merchants, holdings, account names and anything you type are never recorded.
        </p>
      </details>

      {summary && summary.totalEvents > 0 ? (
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
      ) : null}

      {summary ? (
        <div className={styles.row}>
          <div className={styles.rowLabel}>
            <div className={styles.rowTitle}>Your usage data</div>
            <div className={styles.rowDesc}>
              {summary.totalEvents === 1 ? "1 record" : `${summary.totalEvents} records`} about you.
              {older > 0
                ? ` ${older} older ones were recorded for the whole workspace, before this was a personal choice.`
                : null}
              {stored > 0 && (recipients.vercel || recipients.postHog)
                ? " Copies already sent elsewhere can't be deleted from here, but they no longer lead back to you once this is."
                : null}
            </div>
          </div>
          <div className={styles.rowControl}>
            <a className="btn btn-sm" href="/api/telemetry/export" download>
              <Download size={11} />
              Download
            </a>
            <button
              className="btn btn-sm"
              type="button"
              disabled={busy || stored === 0}
              onClick={erase}
            >
              Delete
            </button>
          </div>
        </div>
      ) : null}
      <ErrorLine error={error} />
    </Panel>
  );
}
