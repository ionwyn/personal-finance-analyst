"use client";

import { Download, HardDriveDownload, Trash2, WifiOff } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";

import { Button, Panel, Switch } from "@/components/ui";
import { formatRelativeTime } from "@/lib/format";
import { canLockOfflineCopies, type OfflineLock } from "@/lib/pwa/offline-lock";
import {
  clearOfflineSnapshots,
  getOfflineLock,
  listOfflineSnapshotMeta,
  turnOffOfflineCopies,
  turnOnOfflineCopies,
  type OfflineSnapshotMeta,
} from "@/lib/pwa/offline-snapshots";

import { ErrorLine } from "./settings-form";
import styles from "./settings.module.scss";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

function Row({
  title,
  desc,
  children,
}: {
  title: string;
  desc?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={styles.row}>
      <div className={styles.rowLabel}>
        <div className={styles.rowTitle}>{title}</div>
        {desc ? <div className={styles.rowDesc}>{desc}</div> : null}
      </div>
      <div className={styles.rowControl}>{children}</div>
    </div>
  );
}

const never = () => () => {};

async function serviceWorkerState(): Promise<string> {
  if (!("serviceWorker" in navigator)) return "Unsupported";
  const registration = await navigator.serviceWorker.ready;
  return registration.active ? "Ready" : "Registered";
}

const NOT_SUPPORTED =
  "This browser can’t lock copies with a passkey, so it doesn’t keep any. Update it, or try another one.";

export function AppOfflineSection({
  owner,
}: {
  owner: Pick<OfflineLock, "userId" | "passkeyDomain">;
}) {
  const standalone = useSyncExternalStore(
    never,
    () => window.matchMedia("(display-mode: standalone)").matches,
    () => false
  );
  const [swState, setSwState] = useState("Checking");
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  /** Null until this device has answered. */
  const [supported, setSupported] = useState<boolean | null>(null);
  const [copiesOn, setCopiesOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [snapshotMeta, setSnapshotMeta] = useState<OfflineSnapshotMeta[]>([]);

  useEffect(() => {
    void serviceWorkerState().then(setSwState);
    void canLockOfflineCopies().then(setSupported);
    void refreshCopies();

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
  }, []);

  async function refreshCopies() {
    try {
      const [lock, meta] = await Promise.all([getOfflineLock(), listOfflineSnapshotMeta()]);
      setCopiesOn(lock !== undefined);
      setSnapshotMeta(meta);
    } catch {
      setSupported(false);
    }
  }

  async function install() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  }

  async function change(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (cause) {
      setError((cause as Error).message);
    }
    await refreshCopies();
    setBusy(false);
  }

  const latest = snapshotMeta
    .map((meta) => meta.savedAt)
    .sort()
    .pop();

  return (
    <div className={styles.stack}>
      <Panel title="Install" meta={standalone ? "STANDALONE" : "BROWSER"}>
        <Row
          title="Desktop and mobile install"
          desc="Chromium browsers can show an install prompt here. On iOS, use Safari's Add to Home Screen action."
        >
          <Button
            variant="primary"
            onClick={install}
            disabled={standalone || !installPrompt}
            icon={<Download size={12} />}
          >
            Install
          </Button>
        </Row>
        <Row
          title="Service worker"
          desc="Handles app install assets and the offline fallback page."
        >
          <span className="status idle">
            <i className="pulse" />
            {swState}
          </span>
        </Row>
      </Panel>

      <Panel title="Offline copies" meta={copiesOn ? "LOCKED · ON" : "OFF"}>
        <Row
          title="Keep offline copies"
          desc={
            supported === false
              ? NOT_SUPPORTED
              : "Keeps the last dashboard, holdings and calendar you opened on this device, to read without a connection. Only the passkey you turn this on with opens them."
          }
        >
          <Switch
            isSelected={copiesOn}
            isDisabled={busy || (!supported && !copiesOn)}
            onChange={(on) =>
              void change(on ? () => turnOnOfflineCopies(owner) : turnOffOfflineCopies)
            }
          >
            {copiesOn ? "On" : "Off"}
          </Switch>
        </Row>
        <ErrorLine error={error} />
        <Row
          title="Saved data"
          desc={
            latest
              ? `Last saved ${formatRelativeTime(latest)}`
              : copiesOn
                ? "Nothing saved yet. Open the dashboard, holdings or calendar to save it."
                : "Nothing saved on this device."
          }
        >
          <Button
            onClick={() => void change(clearOfflineSnapshots)}
            disabled={busy || snapshotMeta.length === 0}
            icon={<Trash2 size={12} />}
          >
            Delete copies
          </Button>
        </Row>
        {snapshotMeta.length ? (
          <div style={{ display: "grid", gap: 8, marginTop: 4 }}>
            {snapshotMeta.map((meta) => (
              <div key={meta.kind} className="foot-note" style={{ margin: 0 }}>
                <span>{meta.kind}</span>
                <span>{formatRelativeTime(meta.savedAt)}</span>
              </div>
            ))}
          </div>
        ) : null}
      </Panel>

      <Panel title="Notifications" meta="PLANNED">
        <Row
          title="Native alerts"
          desc="Future work: sync failures, Plaid re-auth, budget thresholds, upcoming bills, and watchlist events."
        >
          <span className="status idle">
            <WifiOff size={11} />
            Not wired
          </span>
        </Row>
        <Row
          title="Desktop app compatibility"
          desc="The same local snapshot boundaries can be reused by a future Electron shell."
        >
          <span className="status success">
            <HardDriveDownload size={11} />
            Compatible
          </span>
        </Row>
      </Panel>
    </div>
  );
}
