"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { requestApi } from "@/lib/client-api";
import type { DiscoveryCandidate } from "@/lib/cycles/utils";

/** Adding or turning down a bill the app spotted, wherever it's offered. */
export function useBillCandidates() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function answer(method: "POST" | "DELETE", candidate: DiscoveryCandidate) {
    setBusyKey(candidate.key);
    setError(null);
    try {
      await requestApi("/api/cycles/discovery", {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          key: candidate.key,
          name: candidate.suggestedName,
          amount: candidate.medianAmount,
          frequency: candidate.frequency,
          merchantPattern: candidate.merchantPattern ?? candidate.key,
          plaidStreamId: candidate.plaidStreamId,
          nextDueDate: method === "POST" ? (candidate.nextDueDate ?? undefined) : undefined,
        }),
      });
      startTransition(() => router.refresh());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save that. Try again.");
    } finally {
      setBusyKey(null);
    }
  }

  return {
    error,
    isBusy: (candidate: DiscoveryCandidate) => pending || busyKey === candidate.key,
    confirm: (candidate: DiscoveryCandidate) => answer("POST", candidate),
    dismiss: (candidate: DiscoveryCandidate) => answer("DELETE", candidate),
  };
}
