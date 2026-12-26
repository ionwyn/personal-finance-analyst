"use client";

import clsx from "clsx";
import { useState } from "react";

import { useConfirmIdentity } from "@/components/actions/confirm-identity";
import { requestApi } from "@/lib/client-api";
import { clearOfflineSnapshots } from "@/lib/pwa/offline-snapshots";

import { ErrorLine, INPUT_STYLE } from "./settings-form";
import styles from "./settings.module.scss";

/** Whose workspace this is: theirs alone, the owner's that they share, or they are the owner. */
export type AccountKind = "own" | "shared" | "owner";

const WHAT_GOES: Record<AccountKind, string> = {
  own: "Disconnects your banks and deletes your transactions, budgets, notes, passkeys and everything else the app holds about you. This can't be undone, so export anything you want to keep first.",
  shared:
    "Deletes your passkeys, your private notes and your usage history. The accounts and transactions stay, because you share them with the owner. This can't be undone.",
  owner:
    "You run this app, so your account can't be deleted here. To remove your data, unlink your banks on the Accounts page, or delete the app's database.",
};

export function DeleteAccount({ kind }: { kind: AccountKind }) {
  const confirmThen = useConfirmIdentity();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function deleteAccount() {
    setBusy(true);
    setError(null);
    try {
      const done = await confirmThen(() =>
        requestApi("/api/settings/account", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ confirm: "delete" }),
        })
      );
      if (done) {
        await clearOfflineSnapshots().catch(() => undefined);
        window.location.replace("/signin?deleted=1");
        return;
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't delete your account. Try again.");
    }
    setBusy(false);
  }

  return (
    <div className={styles.dangerZone}>
      <div className={clsx(styles.dangerRow, styles.dangerRowTall)}>
        <div className={styles.dangerRowInfo}>
          <div className={styles.dangerRowTitle}>Delete my account</div>
          <div className={styles.dangerRowDesc}>{WHAT_GOES[kind]}</div>
          {kind !== "owner" ? (
            <label className={styles.dangerConfirm}>
              <span className={styles.dangerConfirmLabel}>
                Type <code>delete</code> to confirm:
              </span>
              <input
                type="text"
                autoComplete="off"
                autoCapitalize="none"
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                style={{ ...INPUT_STYLE, width: 120 }}
                disabled={busy}
              />
            </label>
          ) : null}
        </div>
        {kind !== "owner" ? (
          <button
            className={clsx("btn", "btn-sm", styles.btnDangerSolid)}
            type="button"
            disabled={busy || typed.trim().toLowerCase() !== "delete"}
            onClick={() => void deleteAccount()}
          >
            {busy ? "Deleting…" : "Delete my account"}
          </button>
        ) : null}
      </div>
      <ErrorLine error={error} />
    </div>
  );
}
