import Link from "next/link";
import clsx from "clsx";
import { AlertTriangle, CheckCircle2, Clock, MinusCircle, XCircle } from "lucide-react";

import { ItemActions } from "@/components/actions/item-actions";
import { SnapTradeConnectionActions } from "@/components/actions/snaptrade-actions";
import { SyncAllButton } from "@/components/actions/sync-all-button";
import { Panel } from "@/components/ui";
import { formatDateTime, formatRelativeTime, formatUtcDate } from "@/lib/format";
import type { ConnectionHealth, DayCell, HealthLevel, SyncHealth } from "@/lib/sync/health";

import styles from "./sync-health.module.scss";

const LEVEL_META: Record<HealthLevel, { label: string; icon: React.ReactNode; cls: string }> = {
  healthy: { label: "Healthy", icon: <CheckCircle2 size={12} />, cls: styles.lvHealthy },
  stale: { label: "Stale", icon: <Clock size={12} />, cls: styles.lvWarn },
  degraded: { label: "Degraded", icon: <AlertTriangle size={12} />, cls: styles.lvWarn },
  error: { label: "Needs attention", icon: <XCircle size={12} />, cls: styles.lvError },
  disabled: { label: "Disabled", icon: <MinusCircle size={12} />, cls: styles.lvMuted },
};

function LevelPill({ level }: { level: HealthLevel }) {
  const meta = LEVEL_META[level];
  return (
    <span className={clsx(styles.level, meta.cls)}>
      {meta.icon}
      {meta.label}
    </span>
  );
}

function dayLabel(day: string) {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function DayStrip({ days }: { days: DayCell[] }) {
  return (
    <div className={styles.strip} role="img" aria-label={stripSummary(days)}>
      {days.map((d) => {
        const cls =
          d.error > 0
            ? styles.cellError
            : d.success > 0
              ? styles.cellOk
              : d.skipped > 0
                ? styles.cellSkip
                : styles.cellNone;
        const parts = [
          d.success ? `${d.success} ok` : null,
          d.error ? `${d.error} failed` : null,
          d.skipped ? `${d.skipped} skipped` : null,
        ].filter(Boolean);
        return (
          <span
            key={d.day}
            className={clsx(styles.cell, cls)}
            title={`${dayLabel(d.day)} · ${parts.length ? parts.join(" · ") : "no runs"}`}
          />
        );
      })}
    </div>
  );
}

function stripSummary(days: DayCell[]) {
  const failedDays = days.filter((d) => d.error > 0).length;
  const activeDays = days.filter((d) => d.success + d.error > 0).length;
  return `${days.length}-day history: ${activeDays} days with runs, ${failedDays} with failures`;
}

function pct(rate: number | null) {
  return rate === null ? "—" : `${Math.round(rate * 100)}%`;
}

function duration(ms: number | null) {
  if (ms === null) return "—";
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

function Meter({ label, used, cap }: { label: string; used: number; cap: number }) {
  const ratio = cap ? Math.min(used / cap, 1) : 0;
  const tone = ratio >= 0.9 ? styles.meterHigh : ratio >= 0.7 ? styles.meterMid : undefined;
  return (
    <div className={styles.meter}>
      <div className={styles.meterHead}>
        <span>{label}</span>
        <span className={styles.mono}>
          {used} / {cap}
        </span>
      </div>
      <div
        className={styles.meterTrack}
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={cap}
        aria-valuenow={used}
      >
        <div className={clsx(styles.meterFill, tone)} style={{ width: `${ratio * 100}%` }} />
      </div>
    </div>
  );
}

function ConnectionActions({ c }: { c: ConnectionHealth }) {
  if (c.provider === "snaptrade") {
    return <SnapTradeConnectionActions connectionId={c.id} status={c.status} />;
  }
  return (
    <ItemActions
      itemId={c.id}
      status={c.status}
      disconnectsAt={c.disconnectsAt}
      hasNewAccounts={c.hasNewAccounts}
    />
  );
}

export function SyncHealthView({ health, isDemo }: { health: SyncHealth; isDemo: boolean }) {
  const { connections, runs, quotas } = health;
  const attention = connections.filter(
    (c) => c.level === "error" || c.level === "degraded" || c.level === "stale"
  );
  const totals = connections.reduce(
    (acc, c) => ({ success: acc.success + c.stats.success, error: acc.error + c.stats.error }),
    { success: 0, error: 0 }
  );
  const completed = totals.success + totals.error;
  const lastSuccess = connections
    .map((c) => c.lastSyncAt)
    .filter((d): d is string => Boolean(d))
    .sort()
    .at(-1);
  const plaidItems = connections.filter((c) => c.provider === "plaid");
  const valafi = quotas.valafi;
  const historyMax = Math.max(1, ...valafi.history.map((h) => h.requests));

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Sync Health</h1>
          <div className="page-sub">
            {connections.length} CONNECTIONS · LAST 14 DAYS · UPDATED{" "}
            {formatDateTime(health.generatedAt)}
          </div>
        </div>
        {!isDemo ? (
          <div className="page-actions">
            <SyncAllButton
              items={plaidItems.filter((c) => c.status !== "ERROR")}
              hasSnaptrade={connections.some(
                (c) => c.provider === "snaptrade" && c.status !== "DISABLED"
              )}
            />
          </div>
        ) : null}
      </div>

      <div className="summary-bar">
        <div className="cell">
          <div className="lbl">Overall</div>
          <div className="val">
            <LevelPill level={health.overall} />
          </div>
        </div>
        <div className="cell">
          <div className="lbl">Needs attention</div>
          <div className="val" style={{ color: attention.length ? "var(--warn)" : undefined }}>
            {attention.length} / {connections.length}
          </div>
        </div>
        <div className="cell">
          <div className="lbl">Success rate · 14d</div>
          <div className="val">{completed ? pct(totals.success / completed) : "—"}</div>
        </div>
        <div className="cell">
          <div className="lbl">Last successful sync</div>
          <div className="val">{lastSuccess ? formatRelativeTime(lastSuccess) : "—"}</div>
        </div>
      </div>

      <div className={styles.stack}>
        <Panel title="Connections" meta="14-DAY RUN HISTORY" flush>
          {connections.length === 0 ? (
            <div className={styles.empty}>
              No connections yet. Link a bank or brokerage from{" "}
              <Link href="/app/accounts">Accounts</Link>.
            </div>
          ) : (
            <>
              <div className={styles.tableWrap}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Connection</th>
                      <th>Health</th>
                      <th>Last sync</th>
                      <th>Last 14 days</th>
                      <th className="num">Success</th>
                      <th className="num">Avg time</th>
                      <th>Notes</th>
                      {!isDemo ? <th /> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {connections.map((c) => (
                      <tr
                        key={`${c.provider}:${c.id}`}
                        className={c.level === "error" ? styles.rowError : undefined}
                      >
                        <td>
                          <div className={styles.connName}>{c.name}</div>
                          <div className={styles.connSub}>
                            {c.provider === "plaid" ? "BANK · PLAID" : "BROKERAGE · SNAPTRADE"} ·{" "}
                            {c.accountCount} acct{c.accountCount === 1 ? "" : "s"}
                          </div>
                        </td>
                        <td>
                          <LevelPill level={c.level} />
                        </td>
                        <td
                          className="mono"
                          title={c.lastSyncAt ? formatDateTime(c.lastSyncAt) : undefined}
                        >
                          {c.lastSyncAt ? formatRelativeTime(c.lastSyncAt) : "Never"}
                        </td>
                        <td>
                          <DayStrip days={c.days} />
                        </td>
                        <td className="num mono">{pct(c.stats.successRate)}</td>
                        <td className="num mono">{duration(c.stats.avgDurationMs)}</td>
                        <td className={styles.notes}>
                          <div>{c.reason}</div>
                          {c.hasNewAccounts ? (
                            <div>Has accounts that aren&rsquo;t here yet</div>
                          ) : null}
                          {c.errorCode ? (
                            <div className={styles.errCode} title={c.errorMessage ?? undefined}>
                              {c.errorCode}
                            </div>
                          ) : null}
                        </td>
                        {!isDemo ? (
                          <td style={{ textAlign: "right" }}>
                            <ConnectionActions c={c} />
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className={styles.legend}>
                <span>
                  <i className={clsx(styles.cell, styles.cellOk)} /> All runs succeeded
                </span>
                <span>
                  <i className={clsx(styles.cell, styles.cellError)} /> At least one failure
                </span>
                <span>
                  <i className={clsx(styles.cell, styles.cellSkip)} /> Skipped (locked)
                </span>
                <span>
                  <i className={clsx(styles.cell, styles.cellNone)} /> No runs
                </span>
              </div>
            </>
          )}
        </Panel>

        <div className={styles.quotaGrid}>
          <Panel
            title="Vala-Fi quota"
            meta={`${formatUtcDate(valafi.date).toUpperCase()} · UTC DAY`}
          >
            {valafi.source === "disabled" ? (
              <div className={styles.muted}>
                Not configured — set VALAFI_API_KEY to enable supply-chain data.
              </div>
            ) : (
              <>
                <Meter label="Requests" used={valafi.requests} cap={valafi.requestCap} />
                <Meter label="Unique tickers" used={valafi.uniqueTickers} cap={valafi.tickerCap} />
                <div className={styles.historyHead}>
                  <span>Requests · last 14 days</span>
                  <span className={styles.mono}>
                    {valafi.remoteSyncedAt
                      ? `reconciled ${formatRelativeTime(valafi.remoteSyncedAt)}`
                      : "local count"}
                  </span>
                </div>
                <div className={styles.history} role="img" aria-label="Vala-Fi requests per day">
                  {valafi.history.map((h) => (
                    <span
                      key={h.date}
                      className={styles.historyBar}
                      style={{
                        height: `${Math.max((h.requests / historyMax) * 100, h.requests ? 6 : 2)}%`,
                      }}
                      title={`${dayLabel(h.date)} · ${h.requests} / ${valafi.requestCap} requests`}
                    />
                  ))}
                </div>
                {valafi.history.every((h) => h.requests === 0) ? (
                  <div className={styles.footnote}>No Vala-Fi requests in the last 14 days.</div>
                ) : null}
              </>
            )}
          </Panel>

          <Panel
            title="Plaid Recurring"
            meta={quotas.plaidRecurringEnabled ? "ENABLED · DAILY GATE" : "DISABLED"}
          >
            {!quotas.plaidRecurringEnabled ? (
              <div className={styles.muted}>
                Live recurring fetches are off (ENABLE_PLAID_RECURRING=false). No Plaid Recurring
                charges accrue.
              </div>
            ) : plaidItems.length === 0 ? (
              <div className={styles.muted}>No Plaid items.</div>
            ) : (
              <ul className={styles.recurringList}>
                {plaidItems.map((c) => (
                  <li key={c.id}>
                    <span>{c.name}</span>
                    <span className={styles.mono}>
                      {c.lastRecurringFetchAt
                        ? `fetched ${formatRelativeTime(c.lastRecurringFetchAt)}`
                        : "never fetched"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <div className={styles.footnote}>
              At most one paid fetch per item per day, during sync.
            </div>
          </Panel>
        </div>

        <Panel title="Recent runs" meta={`LATEST ${runs.length}`} flush>
          {runs.length === 0 ? (
            <div className={styles.empty}>No sync runs recorded yet.</div>
          ) : (
            <div className={styles.tableWrap}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Started</th>
                    <th>Connection</th>
                    <th>Source</th>
                    <th>Status</th>
                    <th>Result</th>
                    <th className="num">Duration</th>
                    <th>Error</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((r) => (
                    <tr
                      key={`${r.provider}:${r.id}`}
                      className={r.status === "ERROR" ? styles.rowError : undefined}
                    >
                      <td className="mono">{formatDateTime(r.startedAt)}</td>
                      <td>{r.connection}</td>
                      <td className="mono">{r.source}</td>
                      <td>
                        <span
                          className={clsx(
                            styles.runStatus,
                            r.status === "SUCCESS"
                              ? styles.lvHealthy
                              : r.status === "ERROR"
                                ? styles.lvError
                                : styles.lvMuted
                          )}
                        >
                          {r.status === "SUCCESS" ? (
                            <CheckCircle2 size={11} />
                          ) : r.status === "ERROR" ? (
                            <XCircle size={11} />
                          ) : (
                            <MinusCircle size={11} />
                          )}
                          {r.status}
                        </span>
                      </td>
                      <td className="mono">{r.status === "SUCCESS" ? r.summary : "—"}</td>
                      <td className="num mono">{duration(r.durationMs)}</td>
                      <td
                        className={clsx(
                          "mono",
                          r.errorCode || r.errorMessage ? styles.errCode : styles.muted
                        )}
                        title={r.errorMessage ?? undefined}
                      >
                        {r.errorCode ?? (r.errorMessage ? "ERROR" : "—")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}
