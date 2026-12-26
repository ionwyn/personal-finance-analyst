"use client";

import { Download, Trash2 } from "lucide-react";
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
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  /** Null until this device has answered. */
  const [supported, setSupported] = useState<boolean | null>(null);
  const [copiesOn, setCopiesOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [snapshotMeta, setSnapshotMeta] = useState<OfflineSnapshotMeta[]>([]);

  useEffect(() => {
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
      <Panel title="Install" meta={standalone ? "INSTALLED" : undefined}>
        <Row
          title="Install the app"
          desc="On an iPhone or iPad, open this page in Safari and choose Share, then Add to Home Screen."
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
    </div>
  );
}
