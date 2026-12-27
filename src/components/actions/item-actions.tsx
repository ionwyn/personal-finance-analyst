"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { KeyRound, RefreshCcw, Unlink } from "lucide-react";
import type { PlaidLinkOnSuccess } from "react-plaid-link";

import { Button } from "@/components/ui";
import { requestApi } from "@/lib/client-api";

import { useConfirmIdentity } from "./confirm-identity";

// react-plaid-link only loads when a re-auth (update mode) flow starts.
const PlaidLinkLauncher = dynamic(
  () => import("./plaid-link-launcher").then((m) => m.PlaidLinkLauncher),
  { ssr: false }
);

export function ItemActions({ itemId, status }: { itemId: string; status: string }) {
  const router = useRouter();
  const confirmThen = useConfirmIdentity();
  const [busy, setBusy] = useState<"sync" | "unlink" | "reauth" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reauthToken, setReauthToken] = useState<string | null>(null);

  const handleReauthSuccess = useCallback<PlaidLinkOnSuccess>(async () => {
    // Update mode repaired the item in place; pull fresh data and refresh.
    try {
      await fetch(`/api/plaid/items/${itemId}/sync`, { method: "POST" });
    } catch {
      // sync failure is non-fatal — the item is already re-authenticated
    }
    setReauthToken(null);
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

  const reauth = useCallback(async () => {
    setBusy("reauth");
    setError(null);
    try {
      const response = await fetch(`/api/plaid/items/${itemId}/update-link-token`, {
        method: "POST",
      });
      if (!response.ok) throw new Error("Could not start re-authentication.");
      const body = (await response.json()) as { link_token: string };
      setReauthToken(body.link_token);
    } catch (reauthError) {
      setError(reauthError instanceof Error ? reauthError.message : "Re-authentication failed.");
      setBusy(null);
    }
  }, [itemId]);

  async function unlink() {
    if (
      !window.confirm(
        "Unlink this bank? This permanently deletes its accounts, transactions and balance " +
          "history from the app. This can't be undone."
      )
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
      {status === "ERROR" ? (
        <Button
          variant="primary"
          size="sm"
          onClick={() => void reauth()}
          disabled={Boolean(busy)}
          icon={<KeyRound size={11} />}
          title="Re-authenticate this bank connection"
        >
          {busy === "reauth" ? "Starting…" : "Re-authenticate"}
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
      {reauthToken ? (
        <PlaidLinkLauncher
          key={reauthToken}
          token={reauthToken}
          onSuccess={handleReauthSuccess}
          onExit={() => {
            setReauthToken(null);
            setBusy(null);
          }}
          onOpen={() => setBusy(null)}
        />
      ) : null}
    </>
  );
}
