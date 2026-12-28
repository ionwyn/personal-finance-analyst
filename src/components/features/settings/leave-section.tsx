"use client";

import clsx from "clsx";
import { useState } from "react";

import { useConfirmIdentity } from "@/components/actions/confirm-identity";
import { useMessages } from "@/components/actions/messages";
import { requestApi } from "@/lib/client-api";
import { turnOffOfflineCopies } from "@/lib/pwa/offline-snapshots";
import { dropQueue } from "@/lib/telemetry/client";

import { ErrorLine, INPUT_STYLE } from "./settings-form";
import styles from "./settings.module.scss";

const CLOSE = {
  title: "Close workspace",
  what: "Disconnects every bank and brokerage, then deletes all the data in this workspace, your passkeys and your access, and signs you out. Anyone who shares the workspace loses its data too. Export first if you want a copy. This can't be undone.",
  word: "close",
  busy: "Closing…",
  url: "/api/settings/workspace",
  then: "/signin?closed=1",
};

/** For people who share the owner's workspace, which isn't theirs to close. */
const DELETE_ACCOUNT = {
  title: "Delete my account",
  what: "Deletes your passkeys, your private notes and your usage history, and signs you out. The accounts and transactions stay, because you share them with the owner. This can't be undone.",
  word: "delete",
  busy: "Deleting…",
  url: "/api/settings/account",
  then: "/signin?deleted=1",
};

export function LeaveSection({ mayClose, isDemo }: { mayClose: boolean; isDemo: boolean }) {
  const way = mayClose ? CLOSE : DELETE_ACCOUNT;
  const confirmThen = useConfirmIdentity();
  const { ask } = useMessages();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function leave() {
    setBusy(true);
    setError(null);
    try {
      const response = await confirmThen(() =>
        requestApi(way.url, {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ confirm: way.word }),
        })
      );
      if (response) {
        const { notRevoked = [] } = (await response.json()) as { notRevoked?: string[] };
        dropQueue();
        await turnOffOfflineCopies().catch(() => undefined);
        if (notRevoked.length > 0) {
          await ask({
            title: "Your data is deleted",
            text: `These didn't confirm that they were disconnected: ${notRevoked.join(", ")}. To be sure, remove this app's access in their own settings.`,
            yes: "Got it",
            onlyYes: true,
          });
        }
        window.location.replace(way.then);
        return;
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That didn't work. Try again.");
    }
    setBusy(false);
  }

  return (
    <div className={styles.dangerZone}>
      <div className={clsx(styles.dangerRow, styles.dangerRowTall)}>
        <div className={styles.dangerRowInfo}>
          <div className={styles.dangerRowTitle}>{way.title}</div>
          <div className={styles.dangerRowDesc}>{way.what}</div>
          <label className={styles.dangerConfirm}>
            <span className={styles.dangerConfirmLabel}>
              Type <code>{way.word}</code> to confirm:
            </span>
            <input
              type="text"
              autoComplete="off"
              autoCapitalize="none"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              style={{ ...INPUT_STYLE, width: 120 }}
              disabled={isDemo || busy}
            />
          </label>
        </div>
        <button
          className={clsx("btn", "btn-sm", styles.btnDangerSolid)}
          type="button"
          disabled={isDemo || busy || typed.trim().toLowerCase() !== way.word}
          onClick={() => void leave()}
        >
          {busy ? way.busy : way.title}
        </button>
      </div>
      <ErrorLine error={error} />
    </div>
  );
}
