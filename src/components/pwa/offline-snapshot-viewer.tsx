"use client";

import { useEffect, useState } from "react";

import { Button, Panel } from "@/components/ui";
import { IDLE_MS } from "@/lib/auth/limits";
import { formatMoney, formatRelativeTime, formatUtcDate } from "@/lib/format";
import type { OfflineLock } from "@/lib/pwa/offline-lock";
import {
  clearOfflineSnapshots,
  getOfflineLock,
  listOfflineSnapshotMeta,
  openOfflineSnapshots,
  type OpenedSnapshots,
} from "@/lib/pwa/offline-snapshots";

/** Copies on this device, still locked. */
type Saved = { lock: OfflineLock; latest: string };

const text = { color: "var(--text-3)", fontSize: 13 } as const;
const metrics = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))",
  gap: 12,
} as const;
const row = { ...text, display: "flex", justifyContent: "space-between", gap: 12 } as const;

export function OfflineSnapshotViewer() {
  /** Undefined until this device has been checked, null when there are none. */
  const [saved, setSaved] = useState<Saved | null>();
  const [snapshots, setSnapshots] = useState<OpenedSnapshots | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([getOfflineLock(), listOfflineSnapshotMeta()])
      .then(([lock, [newest]]) =>
        setSaved(lock && newest ? { lock, latest: newest.savedAt } : null)
      )
      .catch(() => setSaved(null));
  }, []);

  // The same limit as the app itself, an hour, but counted from opening them.
  useEffect(() => {
    if (!snapshots) return;
    const closeAt = Date.now() + IDLE_MS;
    const check = () => {
      if (Date.now() >= closeAt) setSnapshots(null);
    };
    const timer = window.setTimeout(check, IDLE_MS);
    // Phones pause apps in the background, so the timer alone isn't enough.
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [snapshots]);

  async function open(lock: OfflineLock) {
    setBusy(true);
    setError(null);
    try {
      setSnapshots(await openOfflineSnapshots(lock));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't open these copies.");
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    await clearOfflineSnapshots();
    setSnapshots(null);
    setSaved(null);
  }

  if (saved === undefined) return <p style={text}>Checking this device for offline copies.</p>;

  if (!saved) {
    return (
      <p style={text}>
        No offline copies are saved on this device. Reconnect, turn them on in Settings → App &amp;
        Offline, and open the pages you want to keep.
      </p>
    );
  }

  if (!snapshots) {
    return (
      <div style={{ display: "grid", justifyItems: "center", gap: 12, maxWidth: 420 }}>
        <p style={{ ...text, textAlign: "center" }}>
          Copies from {formatRelativeTime(saved.latest)} are on this device, locked with your
          passkey.
        </p>
        <Button variant="primary" disabled={busy} onClick={() => void open(saved.lock)}>
          Open with your passkey
        </Button>
        {error ? (
          <p className="form-error" role="alert" style={{ textAlign: "center" }}>
            {error} If you no longer have the passkey you turned them on with, delete them.
          </p>
        ) : null}
        <Button size="sm" variant="ghost" onClick={() => void clear()}>
          Delete them
        </Button>
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: 14, width: "min(960px, 100%)" }}>
      <div style={{ ...row, alignItems: "center" }}>
        <span>Saved {formatRelativeTime(saved.latest)}</span>
        <Button size="sm" variant="ghost" onClick={() => void clear()}>
          Delete them
        </Button>
      </div>

      {snapshots.dashboard ? (
        <Panel title="Dashboard" meta={`Saved ${formatRelativeTime(snapshots.dashboard.savedAt)}`}>
          <div style={metrics}>
            <OfflineMetric
              label="Net worth"
              value={formatMoney(snapshots.dashboard.data.totals.currentBalance)}
            />
            <OfflineMetric
              label="Monthly spend"
              value={formatMoney(snapshots.dashboard.data.totals.monthlySpend)}
            />
            <OfflineMetric
              label="Investments"
              value={formatMoney(snapshots.dashboard.data.investmentSummary.portfolioCAD)}
            />
          </div>
          <OfflineList
            title="Recent transactions"
            rows={snapshots.dashboard.data.recentTransactions.slice(0, 5).map((tx) => ({
              key: tx.id,
              label: tx.name,
              value: formatMoney(tx.amount),
            }))}
          />
        </Panel>
      ) : null}

      {snapshots.holdings ? (
        <Panel title="Holdings" meta={`Saved ${formatRelativeTime(snapshots.holdings.savedAt)}`}>
          <div style={metrics}>
            <OfflineMetric
              label="Portfolio"
              value={formatMoney(snapshots.holdings.data.summary.portfolioCAD)}
            />
            <OfflineMetric
              label="Cash"
              value={formatMoney(snapshots.holdings.data.summary.cashCAD)}
            />
            <OfflineMetric
              label="Positions"
              value={String(snapshots.holdings.data.summary.positionCount)}
            />
          </div>
          <OfflineList
            title="Largest positions"
            rows={[...snapshots.holdings.data.holdings]
              .sort((a, b) => b.mvCAD - a.mvCAD)
              .slice(0, 8)
              .map((h) => ({ key: h.symbol, label: h.symbol, value: formatMoney(h.mvCAD) }))}
          />
        </Panel>
      ) : null}

      {snapshots.calendar ? (
        <Panel title="Calendar" meta={`Saved ${formatRelativeTime(snapshots.calendar.savedAt)}`}>
          <OfflineList
            title="Upcoming"
            rows={snapshots.calendar.data.upcomingEvents.slice(0, 10).map((event) => ({
              key: event.id,
              label: `${formatUtcDate(event.date)} · ${event.title}`,
              value: event.source,
            }))}
          />
        </Panel>
      ) : null}
    </div>
  );
}

function OfflineMetric({ label, value }: { label: string; value: string }) {
  return (
    <div
      style={{
        border: "1px solid var(--border-subtle)",
        borderRadius: "var(--radius)",
        padding: 12,
      }}
    >
      <div className="panel-meta">{label}</div>
      <div style={{ fontSize: 16, marginTop: 4 }}>{value}</div>
    </div>
  );
}

function OfflineList({
  title,
  rows,
}: {
  title: string;
  rows: Array<{ key: string; label: string; value: string }>;
}) {
  if (rows.length === 0) return null;
  return (
    <div style={{ marginTop: 14 }}>
      <div className="panel-meta" style={{ marginBottom: 8 }}>
        {title}
      </div>
      <div style={{ display: "grid", gap: 6 }}>
        {rows.map((item) => (
          <div key={item.key} style={row}>
            <span>{item.label}</span>
            <span>{item.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
