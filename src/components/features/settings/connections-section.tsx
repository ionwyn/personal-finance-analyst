import Link from "next/link";

import { LocalTime } from "@/components/shared/local-time";
import { Panel } from "@/components/ui";
import { ItemActions, type BankWarnings } from "@/components/actions/item-actions";
import { SnapTradeConnectionActions } from "@/components/actions/snaptrade-actions";
import { InstitutionLogo } from "@/components/shared/institution-logo";
import { formatMonthDay, formatRelativeTime } from "@/lib/format";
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

      <Panel title="Banks" meta={`${items.length} linked`} flush>
        {items.length === 0 ? (
          <div style={{ padding: 16, fontSize: 13, color: "var(--text-3)" }}>
            No linked banks yet.
          </div>
        ) : (
          <table className="table stacks">
            <thead>
              <tr>
                <th>Bank</th>
                <th className="num">Accounts</th>
                <th>Last sync</th>
                <th>Status</th>
                {!isDemo ? <th style={{ width: 160, textAlign: "right" }}></th> : null}
              </tr>
            </thead>
            <tbody>
              {items.map((inst) => {
                return (
                  <tr
                    key={inst.id}
                    className={inst.status === "ERROR" ? styles.rowWarn : undefined}
                  >
                    <td>
                      <div className={styles.connName}>
                        <InstitutionLogo name={inst.name} size={26} />
                        {inst.name}
                      </div>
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
                    <td className="num" data-label="Accounts">
                      {inst.accountCount}
                    </td>
                    <td data-label="Last sync">
                      {inst.lastSyncAt ? formatRelativeTime(inst.lastSyncAt) : "never"}
                    </td>
                    <td data-label="Status">{statusPill(inst.status)}</td>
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
        <Panel title="Brokerages" meta={`${brokerages.length} linked`} flush>
          <table className="table stacks">
            <thead>
              <tr>
                <th>Brokerage</th>
                <th className="num">Accounts</th>
                <th>Last sync</th>
                <th>Status</th>
                {!isDemo ? <th style={{ width: 160, textAlign: "right" }}></th> : null}
              </tr>
            </thead>
            <tbody>
              {brokerages.map((brokerage) => {
                return (
                  <tr
                    key={brokerage.id}
                    className={
                      STATUS_PILLS[brokerage.status]?.[0] === "error" ? styles.rowWarn : undefined
                    }
                  >
                    <td>
                      <div className={styles.connName}>
                        <InstitutionLogo name={brokerage.name} size={26} />
                        {brokerage.name}
                      </div>
                    </td>
                    <td className="num" data-label="Accounts">
                      {brokerage.accountCount}
                    </td>
                    <td data-label="Last sync">
                      {brokerage.lastSyncAt ? formatRelativeTime(brokerage.lastSyncAt) : "never"}
                    </td>
                    <td data-label="Status">
                      {brokerage.status === "ERROR" ? (
                        <span className="status error">
                          <i className="pulse" />
                          Last sync failed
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
            See sync health →
          </Link>
        }
        flush
      >
        {syncRuns.length === 0 ? (
          <div style={{ padding: 16, fontSize: 13, color: "var(--text-3)" }}>No updates yet.</div>
        ) : (
          <table className="table stacks">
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
                  <td>
                    <LocalTime at={r.startedAt} />
                  </td>
                  <td data-label="Bank">{r.institution}</td>
                  <td data-label="Status">
                    <span
                      className={`${styles.runDot} ${r.status === "SUCCESS" ? styles.pos : r.status === "ERROR" ? styles.neg : styles.inf}`}
                    >
                      ●
                    </span>
                    {RUN_LABELS[r.status] ?? "Running"}
                  </td>
                  <td className="num" data-label="New">
                    {r.added || "—"}
                  </td>
                  <td className="num" data-label="Changed">
                    {r.modified || "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}
