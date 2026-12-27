"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, RefreshCw, Unlink } from "lucide-react";

import { useBrokerageAllowed } from "@/components/layout/workspace-context";
import { Button } from "@/components/ui";
import { requestApi } from "@/lib/client-api";

import { useConfirmIdentity } from "./confirm-identity";

export function SnapTradeLinkButton({ compact = false }: { compact?: boolean }) {
  const allowed = useBrokerageAllowed();
  const confirmThen = useConfirmIdentity();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const response = await confirmThen(() =>
        requestApi("/api/snaptrade/login", { method: "POST" })
      );
      if (!response) return setBusy(false);
      const body = (await response.json()) as { redirectURI?: string };
      if (!body.redirectURI) throw new Error("SnapTrade did not return a connection URL.");
      window.location.href = body.redirectURI;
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

export function SnapTradeConnectionActions({ connectionId }: { connectionId: string }) {
  const allowed = useBrokerageAllowed();
  const router = useRouter();
  const confirmThen = useConfirmIdentity();
  const [busyAction, setBusyAction] = useState<"sync" | "unlink" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(action: "sync" | "unlink") {
    if (
      action === "unlink" &&
      !window.confirm(
        "Unlink this brokerage? This permanently deletes its accounts, holdings, activity and " +
          "performance history, including any history you imported. This cannot be undone."
      )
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
      <Button
        size="sm"
        data-track="brokerage.sync"
        onClick={() => run("sync")}
        disabled={Boolean(busyAction)}
        icon={<RefreshCw size={11} className={busyAction === "sync" ? "spin" : undefined} />}
      >
        Sync
      </Button>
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
