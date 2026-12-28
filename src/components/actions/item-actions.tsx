"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { KeyRound, ListPlus, RefreshCcw, Unlink } from "lucide-react";
import type { PlaidLinkOnSuccess } from "react-plaid-link";

import { Button } from "@/components/ui";
import { requestApi } from "@/lib/client-api";

import { useConfirmIdentity } from "./confirm-identity";
import { useMessages } from "./messages";

// react-plaid-link only loads when a re-auth (update mode) flow starts.
const PlaidLinkLauncher = dynamic(
  () => import("./plaid-link-launcher").then((m) => m.PlaidLinkLauncher),
  { ssr: false }
);

export type BankWarnings = {
  /** When the bank stops working, unless someone signs in to it again. */
  disconnectsAt?: string | null;
  /** The bank has accounts that aren't shared with the app yet. */
  hasNewAccounts?: boolean;
};

export function ItemActions({
  itemId,
  status,
  disconnectsAt,
  hasNewAccounts = false,
  canChooseAccounts = hasNewAccounts,
}: BankWarnings & {
  itemId: string;
  status: string;
  /** Offers the bank's list of accounts even when there's nothing new on it. */
  canChooseAccounts?: boolean;
}) {
  const router = useRouter();
  const confirmThen = useConfirmIdentity();
  const { ask } = useMessages();
  const [busy, setBusy] = useState<"sync" | "unlink" | "reauth" | "accounts" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [linkToken, setLinkToken] = useState<string | null>(null);

  const handleSignedIn = useCallback<PlaidLinkOnSuccess>(async () => {
    setLinkToken(null);
    setBusy("sync");
    // The bank is fine again even if this fails, and the next sync picks up the rest.
    await fetch(`/api/plaid/items/${itemId}/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ signedInAgain: true }),
    }).catch(() => null);
    setBusy(null);
    router.refresh();
  }, [itemId, router]);

  async function sync() {
    setBusy("sync");
    setError(null);
    try {
      const response = await fetch(`/api/plaid/items/${itemId}/sync`, { method: "POST" });
      if (!response.ok) throw new Error("Could not sync.");
      router.refresh();
    } catch (syncError) {
      setError(syncError instanceof Error ? syncError.message : "Sync failed.");
    } finally {
      setBusy(null);
    }
  }

  /** Opens the bank's own window, to sign in again or to choose which accounts to share. */
  async function openBank(reason: "reauth" | "accounts") {
    setBusy(reason);
    setError(null);
    try {
      const response = await confirmThen(() =>
        requestApi(`/api/plaid/items/${itemId}/update-link-token`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          // With new accounts waiting, one visit settles both.
          body: JSON.stringify({ chooseAccounts: reason === "accounts" || hasNewAccounts }),
        })
      );
      if (!response) return setBusy(null);
      const body = (await response.json()) as { link_token: string };
      setLinkToken(body.link_token);
    } catch (bankError) {
      setError(bankError instanceof Error ? bankError.message : "Couldn't open your bank.");
      setBusy(null);
    }
  }

  async function unlink() {
    if (
      !(await ask({
        title: "Unlink this bank?",
        text: "This deletes its accounts, transactions and balance history from the app. It can't be undone.",
        yes: "Unlink and delete",
        danger: true,
      }))
    ) {
      return;
    }
    setBusy("unlink");
    setError(null);
    try {
      const done = await confirmThen(() =>
        requestApi(`/api/plaid/items/${itemId}`, { method: "DELETE" })
      );
      if (done) router.refresh();
      else setBusy(null);
    } catch (unlinkError) {
      setError(unlinkError instanceof Error ? unlinkError.message : "Unlink failed.");
      setBusy(null);
    }
  }

  const isSyncing = busy === "sync" || status === "SYNCING";
  const connected = status !== "DISCONNECTED";
  const needsSignIn = connected && (status === "ERROR" || Boolean(disconnectsAt));

  return (
    <>
      {connected ? (
        <Button
          size="sm"
          data-track="account.sync"
          onClick={sync}
          disabled={Boolean(busy)}
          icon={<RefreshCcw size={11} className={isSyncing ? "spin" : undefined} />}
        >
          Sync
        </Button>
      ) : null}
      {needsSignIn ? (
        <Button
          variant="primary"
          size="sm"
          data-track="account.reconnect"
          onClick={() => void openBank("reauth")}
          disabled={Boolean(busy)}
          icon={<KeyRound size={11} />}
          title="Re-authenticate this bank connection"
        >
          {busy === "reauth" ? "Starting…" : "Re-authenticate"}
        </Button>
      ) : null}
      {connected && !needsSignIn && canChooseAccounts ? (
        <Button
          variant={hasNewAccounts ? "primary" : undefined}
          size="sm"
          data-track="account.choose"
          onClick={() => void openBank("accounts")}
          disabled={Boolean(busy)}
          icon={<ListPlus size={11} />}
          title="Choose which of this bank's accounts the app can read"
        >
          {busy === "accounts" ? "Starting…" : hasNewAccounts ? "Add accounts" : "Choose accounts"}
        </Button>
      ) : null}
      <Button
        variant="danger"
        size="sm"
        onClick={unlink}
        disabled={Boolean(busy)}
        icon={<Unlink size={11} />}
        title="Unlink this bank and delete its data"
      >
        {connected ? "Unlink" : "Delete"}
      </Button>
      {error ? <span className="inline-error">{error}</span> : null}
      {linkToken ? (
        <PlaidLinkLauncher
          key={linkToken}
          token={linkToken}
          onSuccess={handleSignedIn}
          onExit={() => {
            setLinkToken(null);
            setBusy(null);
          }}
          onOpen={() => setBusy(null)}
        />
      ) : null}
    </>
  );
}
