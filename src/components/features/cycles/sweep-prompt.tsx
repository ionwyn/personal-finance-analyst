"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Wallet } from "lucide-react";

import { formatMoney } from "@/lib/format";
import { Button, Input } from "@/components/ui";

export function SweepPrompt({
  suggestedAmount,
  alreadySwept,
}: {
  suggestedAmount: number;
  alreadySwept: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const [amount, setAmount] = useState<number>(Math.max(0, suggestedAmount));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  if (!open) return null;
  if (alreadySwept > 0) {
    return (
      <section className="panel" style={{ marginBottom: 16, borderColor: "var(--pos)" }}>
        <div className="panel-body" style={{ fontSize: 12 }}>
          <strong style={{ color: "var(--pos)" }}>Noted.</strong> {formatMoney(alreadySwept)} moved
          to savings this cycle. When the transfer arrives from your bank, it replaces this note.
        </div>
      </section>
    );
  }

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/cycles/sweep", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ amount }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Couldn't save that. Try again.");
      startTransition(() => router.refresh());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save that. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function skip() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/cycles/sweep", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Failed to skip");
      setOpen(false);
      startTransition(() => router.refresh());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to skip");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="panel"
      style={{
        marginBottom: 16,
        borderColor: "var(--accent)",
        background: "var(--accent-bg)",
      }}
    >
      <div className="panel-head">
        <div className="panel-title" style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Wallet size={13} style={{ color: "var(--accent-text)" }} />
          Move money to savings
        </div>
      </div>
      <div className="panel-body" style={{ fontSize: 13 }}>
        <p style={{ marginTop: 0, color: "var(--text-2)" }}>
          Your next payday is close, and <strong>{formatMoney(suggestedAmount)}</strong> is safe to
          save. Move it in your bank&rsquo;s app, then note the amount here. This app can&rsquo;t
          move money.
        </p>
        {error ? (
          <div style={{ color: "var(--neg)", fontSize: 12, marginBottom: 8 }}>{error}</div>
        ) : null}
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
          <label
            style={{
              fontSize: 12,
              color: "var(--text-3)",
              textTransform: "uppercase",
              letterSpacing: "0.06em",
            }}
          >
            Amount
          </label>
          <Input
            type="number"
            min={0}
            step={0.01}
            value={amount}
            onChange={(e) => setAmount(Number(e.target.value))}
            disabled={busy}
            className="mono"
            style={{ width: 140, fontVariantNumeric: "tabular-nums" }}
          />
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <Button disabled={busy || amount <= 0} data-track="cycle.sweep" onClick={confirm}>
            I moved it
          </Button>
          <Button variant="ghost" disabled={busy} onClick={skip}>
            Skip this cycle
          </Button>
        </div>
      </div>
    </section>
  );
}
