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
      const syncs = items.map((item) =>
        fetch(`/api/plaid/items/${item.id}/sync`, { method: "POST" })
      );
      if (hasSnaptrade) syncs.push(fetch("/api/snaptrade/sync", { method: "POST" }));
      const results = await Promise.allSettled(syncs);
      const failed = results.filter((r) => r.status === "rejected" || !r.value.ok).length;
      if (failed > 0) {
        setError(
          results.length === 1
            ? "That sync didn’t work. Try again."
            : `${failed} of ${results.length} connections didn’t sync. Try again.`
        );
      }
      router.refresh();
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
