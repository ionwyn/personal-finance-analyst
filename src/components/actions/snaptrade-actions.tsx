"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Loader2, Plus, RefreshCw, Unlink } from "lucide-react";

import { useBrokerageAllowed } from "@/components/layout/workspace-context";
import { Button } from "@/components/ui";
import { requestApi } from "@/lib/client-api";

import { useMessages } from "@/components/actions/messages";
import { useConfirmIdentity } from "./confirm-identity";

/** Set while someone is at SnapTrade's own site, so coming back can be recognised. */
const AT_SNAPTRADE = "brokerage-portal";

/** Goes to SnapTrade's site, to link a brokerage or to sign in again to the one given. */
async function openPortal(
  confirmThen: ReturnType<typeof useConfirmIdentity>,
  connectionId?: string
): Promise<boolean> {
  const response = await confirmThen(() =>
    requestApi("/api/snaptrade/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ connectionId }),
    })
  );
  if (!response) return false;
  const body = (await response.json()) as { redirectURI?: string };
  if (!body.redirectURI) throw new Error("SnapTrade did not return a connection URL.");
  window.sessionStorage.setItem(AT_SNAPTRADE, "1");
  window.location.href = body.redirectURI;
  return true;
}

/** On the page SnapTrade returns to: fetches what was just linked or reconnected. */
export function BrokerageReturn({ className }: { className?: string }) {
  const router = useRouter();
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (!window.sessionStorage.getItem(AT_SNAPTRADE)) return;
    window.sessionStorage.removeItem(AT_SNAPTRADE);
    const outcome = new URLSearchParams(window.location.search).get("status");
    if (outcome === "ABANDONED") return;

    async function fetchAccounts() {
      if (outcome === "ERROR") {
        return setNote("SnapTrade couldn't connect that brokerage. Try again in a few minutes.");
      }
      setNote("Fetching your brokerage accounts. This can take a minute…");
      let arrived = false;
      try {
        const response = await requestApi("/api/snaptrade/sync", { method: "POST" });
        const { sync_run: run } = (await response.json()) as { sync_run?: { status: string } };
        arrived = run?.status !== "ERROR";
      } catch {
        // Said below.
      }
      setNote(
        arrived
          ? null
          : "Your brokerage is connected, but fetching it didn’t finish. Try Sync in a few minutes."
      );
      router.refresh();
    }
    void fetchAccounts();
  }, [router]);

  return note ? (
    <p className={className} role="status">
      {note}
    </p>
  ) : null;
}

export function SnapTradeLinkButton({ compact = false }: { compact?: boolean }) {
  const allowed = useBrokerageAllowed();
  const confirmThen = useConfirmIdentity();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      if (!(await openPortal(confirmThen))) setBusy(false);
    } catch (linkError) {
      setError(linkError instanceof Error ? linkError.message : "SnapTrade Link failed.");
      setBusy(false);
    }
  }

  if (!allowed) return null;
  return (
    <>
      <Button
        variant="primary"
        data-track="brokerage.link"
        onClick={start}
        disabled={busy}
        icon={busy ? <Loader2 size={12} className="spin" /> : <Plus size={12} />}
      >
        {compact ? "Add brokerage" : "Link brokerage"}
      </Button>
      {error ? <span className="inline-error">{error}</span> : null}
    </>
  );
}

export function SnapTradeSyncButton({ compact = false }: { compact?: boolean }) {
  const allowed = useBrokerageAllowed();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sync() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/snaptrade/sync", { method: "POST" });
      if (!response.ok) throw new Error("Could not sync SnapTrade data.");
      router.refresh();
    } catch (syncError) {
      setError(syncError instanceof Error ? syncError.message : "SnapTrade sync failed.");
    } finally {
      setBusy(false);
    }
  }

  if (!allowed) return null;
  return (
    <>
      <Button
        data-track="brokerage.sync"
        onClick={sync}
        disabled={busy}
        icon={<RefreshCw size={compact ? 11 : 12} className={busy ? "spin" : undefined} />}
      >
        {busy ? "Syncing..." : "Sync"}
      </Button>
      {error ? <span className="inline-error">{error}</span> : null}
    </>
  );
}

export function SnapTradeConnectionActions({
  connectionId,
  status,
}: {
  connectionId: string;
  status: string;
}) {
  const allowed = useBrokerageAllowed();
  const router = useRouter();
  const confirmThen = useConfirmIdentity();
  const [busyAction, setBusyAction] = useState<"sync" | "reconnect" | "unlink" | null>(null);
  const { ask } = useMessages();
  const [error, setError] = useState<string | null>(null);
  const signedOut = status === "DISABLED";

  async function reconnect() {
    setBusyAction("reconnect");
    setError(null);
    try {
      if (!(await openPortal(confirmThen, connectionId))) setBusyAction(null);
    } catch (reconnectError) {
      setError(reconnectError instanceof Error ? reconnectError.message : "Reconnecting failed.");
      setBusyAction(null);
    }
  }

  async function run(action: "sync" | "unlink") {
    if (
      action === "unlink" &&
      !(await ask({
        title: "Unlink this brokerage?",
        text: [
          "This deletes its accounts, holdings, activity and performance history, including any " +
            "history you imported. It can't be undone.",
          ...(signedOut ? ["To carry on with this brokerage, choose Reconnect instead."] : []),
        ],
        yes: "Unlink and delete",
        danger: true,
      }))
    ) {
      return;
    }

    setBusyAction(action);
    setError(null);
    try {
      const done = await confirmThen(() =>
        action === "sync"
          ? requestApi("/api/snaptrade/sync", { method: "POST" })
          : requestApi(`/api/snaptrade/connections/${connectionId}`, { method: "DELETE" })
      );
      if (done) router.refresh();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "SnapTrade action failed.");
    } finally {
      setBusyAction(null);
    }
  }

  if (!allowed) return null;
  return (
    <>
      {signedOut ? (
        <Button
          variant="primary"
          size="sm"
          data-track="brokerage.reconnect"
          onClick={reconnect}
          disabled={Boolean(busyAction)}
          icon={<KeyRound size={11} />}
          title="Sign in to this brokerage again. Your history stays."
        >
          {busyAction === "reconnect" ? "Opening…" : "Reconnect"}
        </Button>
      ) : (
        <Button
          size="sm"
          data-track="brokerage.sync"
          onClick={() => run("sync")}
          disabled={Boolean(busyAction)}
          icon={<RefreshCw size={11} className={busyAction === "sync" ? "spin" : undefined} />}
        >
          Sync
        </Button>
      )}
      <Button
        variant="danger"
        size="sm"
        onClick={() => run("unlink")}
        disabled={Boolean(busyAction)}
        icon={<Unlink size={11} />}
      >
        Unlink
      </Button>
      {error ? <span className="inline-error">{error}</span> : null}
    </>
  );
}
