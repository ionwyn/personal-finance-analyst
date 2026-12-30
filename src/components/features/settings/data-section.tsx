"use client";

import { Download } from "lucide-react";
import { useState } from "react";

import { useDownload } from "@/components/actions/confirm-identity";
import { Panel, SegmentedControl } from "@/components/ui";
import { signOut } from "@/lib/auth/client";
import { requestApi } from "@/lib/client-api";
import { turnOffNotifications } from "@/lib/notifications/browser";
import { clearOfflineSnapshots } from "@/lib/pwa/offline-snapshots";
import { track } from "@/lib/telemetry/client";

import { LeaveSection } from "./leave-section";
import { ErrorLine } from "./settings-form";
import styles from "./settings.module.scss";
import { UsageAnalyticsPanel } from "./usage-analytics-panel";

type Period = "30D" | "90D" | "ytd" | "12M" | "all";

function rangeFor(period: Period): { from: string; to: string } {
  const today = new Date();
  // Local calendar fields: toISOString() would roll evenings over to tomorrow.
  const iso = (d: Date) =>
    [d.getFullYear(), d.getMonth() + 1, d.getDate()]
      .map((n) => String(n).padStart(2, "0"))
      .join("-");
  const from = new Date(today);
  switch (period) {
    case "30D":
      from.setDate(from.getDate() - 29);
      break;
    case "90D":
      from.setDate(from.getDate() - 89);
      break;
    case "ytd":
      from.setMonth(0, 1);
      break;
    case "12M":
      from.setFullYear(from.getFullYear() - 1);
      break;
    case "all":
      from.setFullYear(2000, 0, 1);
      break;
  }
  return { from: iso(from), to: iso(today) };
}

const DATASETS = [
  {
    id: "transactions",
    name: "Transactions",
    desc: "Every transaction, with its account and category.",
  },
  {
    id: "holdings",
    name: "Holdings & positions",
    desc: "What you hold, what it cost, and gains or losses.",
  },
  {
    id: "rules",
    name: "Categories & rules",
    desc: "Income sources, where you save, and payments that aren't spending.",
  },
  {
    id: "backup",
    name: "Everything",
    desc: "All of the above, plus balances, goals, budgets and settings.",
  },
] as const;

export function DataSection({
  mayClose,
  isDemo,
}: {
  /** False for people who share the owner's workspace. */
  mayClose: boolean;
  isDemo: boolean;
}) {
  const [period, setPeriod] = useState<Period>("ytd");
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { download, error: exportError } = useDownload();

  const { from, to } = rangeFor(period);

  async function leave(how: () => Promise<void>) {
    setSigningOut(true);
    setError(null);
    try {
      await how();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't sign out. Try again.");
      setSigningOut(false);
    }
  }

  async function signOutEverywhere() {
    await turnOffNotifications().catch(() => undefined);
    await requestApi("/api/settings/sessions", { method: "DELETE" });
    await clearOfflineSnapshots().catch(() => undefined);
    window.location.replace("/signin");
  }

  return (
    <div className={styles.stack}>
      <Panel title="Export">
        <div className={styles.row}>
          <div className={styles.rowLabel}>
            <div className={styles.rowTitle}>Period</div>
            <div className={styles.rowDesc}>
              Which transactions to include. CSV files open in Excel and Google Sheets.
            </div>
          </div>
          <div className={styles.rowControl}>
            <SegmentedControl<Period>
              label="Export period"
              value={period}
              onChange={setPeriod}
              options={[
                { value: "30D", label: "30D" },
                { value: "90D", label: "90D" },
                { value: "ytd", label: "YTD" },
                { value: "12M", label: "12M" },
                { value: "all", label: "All time" },
              ]}
            />
          </div>
        </div>

        <div className={styles.exportGrid} style={{ marginTop: 12 }}>
          {DATASETS.map((d) => {
            const isTransactions = d.id === "transactions";
            const href = isTransactions
              ? `/api/transactions/export?from=${from}&to=${to}&untracked=include`
              : `/api/settings/backup?dataset=${d.id}`;
            return (
              <div key={d.id} className={styles.exportCard}>
                <div>
                  <div className={styles.exportName}>{d.name}</div>
                  <div className={styles.exportDesc}>{d.desc}</div>
                  <div className={styles.exportSize}>
                    {isTransactions ? `CSV · ${from} to ${to}` : "JSON · all time"}
                  </div>
                </div>
                <button
                  className="btn btn-sm"
                  type="button"
                  onClick={async () => {
                    if (await download(href)) track("export_downloaded", { dataset: d.id });
                  }}
                >
                  <Download size={11} />
                  Export
                </button>
              </div>
            );
          })}
        </div>
        <ErrorLine error={exportError} />
      </Panel>

      <Panel title="Signing out">
        <div className={styles.row}>
          <div className={styles.rowLabel}>
            <div className={styles.rowTitle}>Sessions</div>
            <div className={styles.rowDesc}>
              Sign out here, or on every device including this one. Your data and bank connections
              stay as they are.
            </div>
          </div>
          <div className={styles.rowControl}>
            <button
              className="btn btn-sm"
              type="button"
              disabled={isDemo || signingOut}
              onClick={() => leave(signOut)}
            >
              Sign out
            </button>
            <button
              className="btn btn-sm"
              type="button"
              disabled={isDemo || signingOut}
              onClick={() => leave(signOutEverywhere)}
            >
              Sign out all
            </button>
          </div>
        </div>
        <ErrorLine error={error} />
      </Panel>

      <div id="usage-tracking" className={styles.anchor}>
        <UsageAnalyticsPanel />
      </div>

      <LeaveSection mayClose={mayClose} isDemo={isDemo} />
    </div>
  );
}
