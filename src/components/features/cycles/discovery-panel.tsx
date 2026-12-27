"use client";

import { useState } from "react";
import { Check, Sparkles, X } from "lucide-react";

import { formatMoney } from "@/lib/format";
import { Button, IconButton } from "@/components/ui";
import type { DiscoveryCandidate } from "@/lib/cycles/utils";
import { RECURRING_DEBUG } from "@/lib/cycles/recurring-debug";

import { useBillCandidates } from "./use-bill-candidates";

export function DiscoveryPanel({ candidates }: { candidates: DiscoveryCandidate[] }) {
  const [open, setOpen] = useState(false);
  const { error, isBusy: isBusyWith, confirm, dismiss } = useBillCandidates();

  if (candidates.length === 0) return null;

  // DEBUG:recurring remove after rollout — source/fallback summary for the strip.
  const plaidCount = candidates.filter((c) => c.source === "plaid").length;
  const sourceLabel = plaidCount > 0 ? "plaid" : "local";
  const fallbackOn = plaidCount === 0;

  return (
    <div className="panel" style={{ borderColor: "var(--accent-dim)" }}>
      <div className="panel-head">
        <div className="panel-title" style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Sparkles size={13} style={{ color: "var(--accent-text)" }} />
          These look like regular bills
        </div>
        <Button size="sm" variant="ghost" onClick={() => setOpen((o) => !o)}>
          {open ? "Hide" : `Review ${candidates.length}`}
        </Button>
      </div>
      {open ? (
        <div className="panel-body flush">
          {error ? (
            <div style={{ padding: "8px 14px", color: "var(--neg)", fontSize: 12 }}>{error}</div>
          ) : null}
          {/* DEBUG:recurring remove after rollout */}
          {RECURRING_DEBUG ? (
            <div
              style={{
                padding: "6px 14px",
                fontFamily: "var(--font-mono)",
                fontSize: 12,
                color: "var(--text-4)",
                background: "var(--bg-2, rgba(0,0,0,0.03))",
                borderBottom: "1px dashed var(--border)",
              }}
            >
              [DEBUG:recurring] source={sourceLabel} · candidates={candidates.length} · plaid=
              {plaidCount} · fallback={fallbackOn ? "on" : "off"}
            </div>
          ) : null}
          <table className="table" style={{ width: "100%" }}>
            <thead>
              <tr>
                <th>Merchant</th>
                <th>Frequency</th>
                <th className="num">Amount</th>
                <th className="num">Set aside each cycle</th>
                <th className="num">Seen</th>
                <th style={{ width: 130 }}></th>
              </tr>
            </thead>
            <tbody>
              {candidates.map((c) => {
                const isBusy = isBusyWith(c);
                return (
                  <tr key={c.key}>
                    <td>
                      <div>{c.suggestedName}</div>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 6,
                          marginTop: 2,
                          fontSize: 12,
                        }}
                      >
                        {(c.localOccurrences ?? 0) > 0 ? (
                          <span style={{ color: "var(--text-4)" }}>
                            Seen {c.localOccurrences} times
                          </span>
                        ) : null}
                      </div>
                      {/* DEBUG:recurring remove after rollout */}
                      {RECURRING_DEBUG && c.source === "plaid" ? (
                        <div
                          style={{
                            fontFamily: "var(--font-mono)",
                            fontSize: 12,
                            color: "var(--text-4)",
                            marginTop: 2,
                          }}
                        >
                          stream={c.plaidStreamId?.slice(-8)} · {c.plaidStatus} · freqRaw=
                          {c.frequencyRaw} · next=
                          {c.predictedNextDate ? c.predictedNextDate.slice(0, 10) : "—"} · local=
                          {c.localOccurrences ?? 0}×
                        </div>
                      ) : null}
                    </td>
                    <td style={{ color: "var(--text-3)", fontSize: 12 }}>
                      {c.frequency}{" "}
                      <span style={{ color: "var(--text-4)" }}>· ~{c.medianIntervalDays}d</span>
                    </td>
                    <td className="num mono">{formatMoney(c.medianAmount)}</td>
                    <td className="num mono">{formatMoney(c.accrualPerCycle)}</td>
                    <td className="num" style={{ color: "var(--text-3)", fontSize: 12 }}>
                      {c.occurrences}×
                    </td>
                    <td className="num">
                      <IconButton
                        label="Confirm as recurring expense"
                        variant="default"
                        disabled={isBusy}
                        data-track="cycle.confirm-bill"
                        onClick={() => confirm(c)}
                        title="Confirm as recurring expense"
                        style={{ marginRight: 4 }}
                      >
                        <Check size={11} />
                      </IconButton>
                      <IconButton
                        label="Dismiss"
                        disabled={isBusy}
                        onClick={() => dismiss(c)}
                        title="Dismiss"
                      >
                        <X size={11} />
                      </IconButton>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
