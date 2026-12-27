import Link from "next/link";

import { Panel } from "@/components/ui";
import { ItemActions, type BankWarnings } from "@/components/actions/item-actions";
import { SnapTradeConnectionActions } from "@/components/actions/snaptrade-actions";
import { formatDateTime, formatMonthDay, formatRelativeTime } from "@/lib/format";
import type { SyncRunRow } from "@/lib/settings/getSyncRuns";

import styles from "./settings.module.scss";

export type ConnectedPlace = {
  id: string;
  name: string;
  status: string;
  lastSyncAt: string | null;
  accountCount: number;
};

export type ConnectionItem = ConnectedPlace & BankWarnings;

const LOGO_PALETTE = [
  "#117ACA",
  "#016FD0",
  "#138138",
  "#6B21A8",
  "#dc2626",
  "#0891b2",
  "#f59e0b",
  "#7c3aed",
];
function logoFor(name: string) {
  let h = 0;
  for (let i = 0; i < name.length; i += 1) h = (h * 31 + name.charCodeAt(i)) | 0;
  const text =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || "—";
  return { bg: LOGO_PALETTE[Math.abs(h) % LOGO_PALETTE.length], text };
}

const STATUS_PILLS: Record<string, [className: string, label: string]> = {
  SYNCING: ["syncing", "SYNCING"],
  ERROR: ["error", "SIGN IN AGAIN"],
  DISCONNECTED: ["error", "DISCONNECTED"],
  DISABLED: ["error", "SIGN IN AGAIN"],
};

const RUN_LABELS: Record<string, string> = { SUCCESS: "Done", ERROR: "Failed" };

function statusPill(status: string, working = "success") {
  const [cls, label] = STATUS_PILLS[status] ?? [working, "WORKING"];
  return (
    <span className={`status ${cls}`}>
      <i className="pulse" />
      {label}
    </span>
  );
}

export function ConnectionsSection({
  items,
  brokerages,
  syncRuns,
  isDemo,
}: {
  items: ConnectionItem[];
  brokerages: ConnectedPlace[];
  syncRuns: SyncRunRow[];
  isDemo: boolean;
}) {
  return (
    <div className={styles.stack}>
      <Panel title="Updates">
        <div className={styles.row}>
          <div className={styles.rowLabel}>
            <div className={styles.rowTitle}>Automatic updates</div>
            <div className={styles.rowDesc}>
              Once a day, and whenever a bank tells us it has something new.
            </div>
          </div>
          <div className={styles.rowControl}>
            <span className="status idle">
              <i className="pulse" />
              DAILY
            </span>
          </div>
        </div>
      </Panel>

      <Panel title="Banks" meta={`${items.length} LINKED`} flush>
        {items.length === 0 ? (
          <div style={{ padding: 16, fontSize: 12, color: "var(--text-3)" }}>
            No linked banks yet.
          </div>
        ) : (
          <table className="table" style={{ width: "100%" }}>
            <thead>
              <tr>
                <th style={{ width: 36 }}></th>
                <th>Bank</th>
                <th className="num">Accounts</th>
                <th>Last sync</th>
                <th>Status</th>
                {!isDemo ? <th style={{ width: 160, textAlign: "right" }}></th> : null}
              </tr>
            </thead>
            <tbody>
              {items.map((inst) => {
                const logo = logoFor(inst.name);
                return (
                  <tr
                    key={inst.id}
                    className={inst.status === "ERROR" ? styles.rowWarn : undefined}
                  >
                    <td>
                      <div className={styles.connLogo} style={{ background: logo.bg }}>
                        {logo.text}
                      </div>
                    </td>
                    <td>
                      <div className="t-merchant">{inst.name}</div>
                      {inst.status === "ERROR" ? (
                        <div className={styles.connErr}>
                          The bank didn&rsquo;t answer. Sign in again if this goes on.
                        </div>
                      ) : inst.disconnectsAt ? (
                        <div className={styles.connErr}>
                          Stops updating around {formatMonthDay(inst.disconnectsAt)} unless you sign
                          in again.
                        </div>
                      ) : null}
                    </td>
                    <td className="num mono">{inst.accountCount}</td>
                    <td className="mono">
                      {inst.lastSyncAt ? formatRelativeTime(inst.lastSyncAt) : "never"}
                    </td>
                    <td>{statusPill(inst.status)}</td>
                    {!isDemo ? (
                      <td style={{ textAlign: "right" }}>
                        <div style={{ display: "inline-flex", gap: 6 }}>
                          <ItemActions
                            itemId={inst.id}
                            status={inst.status}
                            disconnectsAt={inst.disconnectsAt}
                            hasNewAccounts={inst.hasNewAccounts}
                          />
                        </div>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Panel>

      {brokerages.length > 0 ? (
        <Panel title="Brokerages" meta={`${brokerages.length} LINKED`} flush>
          <table className="table" style={{ width: "100%" }}>
            <thead>
              <tr>
                <th style={{ width: 36 }}></th>
                <th>Brokerage</th>
                <th className="num">Accounts</th>
                <th>Last sync</th>
                <th>Status</th>
                {!isDemo ? <th style={{ width: 160, textAlign: "right" }}></th> : null}
              </tr>
            </thead>
            <tbody>
              {brokerages.map((brokerage) => {
                const logo = logoFor(brokerage.name);
                return (
                  <tr
                    key={brokerage.id}
                    className={
                      STATUS_PILLS[brokerage.status]?.[0] === "error" ? styles.rowWarn : undefined
                    }
                  >
                    <td>
                      <div className={styles.connLogo} style={{ background: logo.bg }}>
                        {logo.text}
                      </div>
                    </td>
                    <td>
                      <div className="t-merchant">{brokerage.name}</div>
                    </td>
                    <td className="num mono">{brokerage.accountCount}</td>
                    <td className="mono">
                      {brokerage.lastSyncAt ? formatRelativeTime(brokerage.lastSyncAt) : "never"}
                    </td>
                    <td>
                      {brokerage.status === "ERROR" ? (
                        <span className="status error">
                          <i className="pulse" />
                          LAST SYNC FAILED
                        </span>
                      ) : (
                        statusPill(brokerage.status, "brokerage")
                      )}
                    </td>
                    {!isDemo ? (
                      <td style={{ textAlign: "right" }}>
                        <div style={{ display: "inline-flex", gap: 6 }}>
                          <SnapTradeConnectionActions
                            connectionId={brokerage.id}
                            status={brokerage.status}
                          />
                        </div>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      ) : null}

      <Panel
        title="Recent updates"
        actions={
          <Link href="/app/sync" className={styles.healthLink}>
            SEE SYNC HEALTH →
          </Link>
        }
        flush
      >
        {syncRuns.length === 0 ? (
          <div style={{ padding: 16, fontSize: 12, color: "var(--text-3)" }}>No updates yet.</div>
        ) : (
          <table className="table" style={{ width: "100%" }}>
            <thead>
              <tr>
                <th>Started</th>
                <th>Bank</th>
                <th>Status</th>
                <th className="num">New</th>
                <th className="num">Changed</th>
              </tr>
            </thead>
            <tbody>
              {syncRuns.map((r) => (
                <tr key={r.id} className={r.status === "ERROR" ? styles.rowWarn : undefined}>
                  <td className="mono">{formatDateTime(r.startedAt)}</td>
                  <td>{r.institution}</td>
                  <td>
                    <span
                      className={`${styles.runDot} ${r.status === "SUCCESS" ? styles.pos : r.status === "ERROR" ? styles.neg : styles.inf}`}
                    >
                      ●
                    </span>
                    {RUN_LABELS[r.status] ?? "Running"}
                  </td>
                  <td className="num mono">{r.added || "—"}</td>
                  <td className="num mono">{r.modified || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}
