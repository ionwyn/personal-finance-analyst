"use client";

import clsx from "clsx";
import { Download, KeyRound, Unlink } from "lucide-react";
import { useState } from "react";

import { useDownload } from "@/components/actions/confirm-identity";
import { Panel, SegmentedControl } from "@/components/ui";
import { signOut } from "@/lib/auth/client";
import { requestApi } from "@/lib/client-api";
import { clearOfflineSnapshots } from "@/lib/pwa/offline-snapshots";
import { track } from "@/lib/telemetry/client";

import { ErrorLine, INPUT_STYLE } from "./settings-form";
import styles from "./settings.module.scss";
import { UsageAnalyticsPanel } from "./usage-analytics-panel";

/*
 * Data & Account.
 *
 * Wired: transaction CSV, JSON export of holdings / rules / everything, signing
 * out here or everywhere, and usage analytics. Still previews: XLSX and OFX, token-key
 * rotation (offline script), and the danger zone.
 */

type Period = "30D" | "90D" | "ytd" | "12M" | "all";
type Format = "csv" | "json" | "xlsx" | "ofx";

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
    desc: "Every transaction with categorization, account, and metadata.",
  },
  {
    id: "holdings",
    name: "Holdings & positions",
    desc: "All investment positions, average cost, and P&L history.",
  },
  {
    id: "rules",
    name: "Categories & rules",
    desc: "Savings destinations, settlement patterns, and income sources.",
  },
  {
    id: "backup",
    name: "Full tenant backup",
    desc: "Everything above plus balances, goals, budgets, and preferences.",
  },
] as const;

export function DataSection({ tenantLabel, isDemo }: { tenantLabel: string; isDemo: boolean }) {
  const [period, setPeriod] = useState<Period>("ytd");
  const [format, setFormat] = useState<Format>("csv");
  const [confirm, setConfirm] = useState("");

  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { download, error: exportError } = useDownload();

  const { from, to } = rangeFor(period);

  /** Where a dataset downloads from in the chosen format, or null if it can't. */
  function exportHref(dataset: (typeof DATASETS)[number]["id"]): string | null {
    if (dataset === "transactions") {
      return format === "csv"
        ? `/api/transactions/export?from=${from}&to=${to}&untracked=include`
        : null;
    }
    return format === "json" ? `/api/settings/backup?dataset=${dataset}` : null;
  }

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
    await requestApi("/api/settings/sessions", { method: "DELETE" });
    await clearOfflineSnapshots().catch(() => undefined);
    window.location.assign("/signin");
  }

  return (
    <div className={styles.stack}>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <span className={styles.tenantChip}>
          tenant <code>{tenantLabel}</code>
        </span>
      </div>

      <Panel title="Export" meta={`PORTABLE · ${format.toUpperCase()}`}>
        <div className={styles.row}>
          <div className={styles.rowLabel}>
            <div className={styles.rowTitle}>Period</div>
            <div className={styles.rowDesc}>Date range applied to the transactions export.</div>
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
        <div className={styles.row}>
          <div className={styles.rowLabel}>
            <div className={styles.rowTitle}>Format</div>
            <div className={styles.rowDesc}>
              Transactions export as CSV; everything else as JSON. XLSX and OFX are planned.
            </div>
          </div>
          <div className={styles.rowControl}>
            <SegmentedControl<Format>
              label="Export format"
              value={format}
              onChange={setFormat}
              options={[
                { value: "csv", label: "CSV" },
                { value: "json", label: "JSON" },
                { value: "xlsx", label: "XLSX" },
                { value: "ofx", label: "OFX" },
              ]}
            />
          </div>
        </div>

        <div className={styles.exportGrid} style={{ marginTop: 12 }}>
          {DATASETS.map((d) => {
            const href = exportHref(d.id);
            const note =
              d.id === "transactions"
                ? "Choose CSV"
                : format === "xlsx" || format === "ofx"
                  ? "Not available yet"
                  : "Choose JSON";
            return (
              <div key={d.id} className={styles.exportCard}>
                <div>
                  <div className={styles.exportName}>{d.name}</div>
                  <div className={styles.exportDesc}>{d.desc}</div>
                  <div className={styles.exportSize}>
                    {!href ? note : d.id === "transactions" ? `${from} → ${to}` : "All time"}
                  </div>
                </div>
                <button
                  className="btn btn-sm"
                  type="button"
                  disabled={!href}
                  title={href ? undefined : note}
                  onClick={async () => {
                    if (href && (await download(href)))
                      track("export_downloaded", { dataset: d.id });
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

      <Panel title="Security">
        <div className={styles.row}>
          <div className={styles.rowLabel}>
            <div className={styles.rowTitle}>Token encryption</div>
            <div className={styles.rowDesc}>
              Plaid &amp; SnapTrade access tokens are encrypted at rest with AES-256-GCM. Keyed
              payloads support offline rotation; rotation status is not tracked in-app yet.
            </div>
          </div>
          <div className={styles.rowControl}>
            <span className="mono" style={{ fontSize: 11, color: "var(--text-3)" }}>
              AES-256-GCM
            </span>
            <button
              className="btn btn-sm"
              type="button"
              disabled
              title="Use npm run token-key:rotate from maintenance mode"
            >
              <KeyRound size={11} />
              Rotate
            </button>
          </div>
        </div>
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

      <div className={styles.dangerZone}>
        <div className={styles.dangerHead}>
          <div>
            <div className={styles.dangerTitle}>Danger zone</div>
            <div className={styles.dangerSub}>
              Destructive, irreversible actions. Preview only — not wired up yet.
            </div>
          </div>
          <div className={styles.dangerBadge}>IRREVERSIBLE</div>
        </div>

        <div className={styles.dangerRow}>
          <div className={styles.dangerRowInfo}>
            <div className={styles.dangerRowTitle}>Unlink all institutions</div>
            <div className={styles.dangerRowDesc}>
              Revoke and remove every linked Plaid bank and SnapTrade brokerage in one go.
            </div>
          </div>
          <button
            className={clsx("btn", "btn-sm", styles.btnDangerSolid)}
            type="button"
            disabled
            title="Not available yet"
          >
            <Unlink size={11} />
            Unlink all
          </button>
        </div>

        <div className={clsx(styles.dangerRow, styles.dangerRowTall)}>
          <div className={styles.dangerRowInfo}>
            <div className={styles.dangerRowTitle}>Purge tenant data</div>
            <div className={styles.dangerRowDesc}>
              Deletes every transaction, holding, rule, goal, and budget for this tenant. Cannot be
              undone.
            </div>
            <div className={styles.dangerConfirm}>
              <span className={styles.dangerConfirmLabel}>
                Type <code>purge</code> to enable:
              </span>
              <input
                type="text"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="purge"
                style={{ ...INPUT_STYLE, width: 120 }}
                disabled={isDemo}
              />
            </div>
          </div>
          <button
            className={clsx("btn", "btn-sm", styles.btnDangerSolid)}
            type="button"
            disabled={isDemo || confirm !== "purge"}
            title="Preview — not wired yet"
          >
            Purge everything
          </button>
        </div>
      </div>
    </div>
  );
}
