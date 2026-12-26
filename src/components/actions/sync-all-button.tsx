"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCcw } from "lucide-react";

import { Button } from "@/components/ui";

export function SyncAllButton({
  items: all,
  hasSnaptrade = false,
}: {
  items: Array<{ id: string; status: string }>;
  hasSnaptrade?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const items = all.filter((item) => item.status !== "DISCONNECTED");
  if (items.length === 0 && !hasSnaptrade) return null;

  async function syncAll() {
    setBusy(true);
    setError(null);
    try {
      const fetches = items.map((item) =>
        fetch(`/api/plaid/items/${item.id}/sync`, { method: "POST" })
      );
      if (hasSnaptrade) fetches.push(fetch("/api/snaptrade/sync", { method: "POST" }));
      await Promise.allSettled(fetches);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sync failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        data-track="account.sync"
        onClick={syncAll}
        disabled={busy}
        icon={<RefreshCcw size={12} className={busy ? "spin" : undefined} />}
      >
        {busy ? "Syncing…" : "Sync all"}
      </Button>
      {error ? <span className="inline-error">{error}</span> : null}
    </>
  );
}
