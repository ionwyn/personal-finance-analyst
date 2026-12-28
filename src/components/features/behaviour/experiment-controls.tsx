"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { useMessages } from "@/components/actions/messages";
import { Button, SegmentedControl } from "@/components/ui";
import { requestApi } from "@/lib/client-api";
import type { ExperimentAction } from "@/lib/experiments/experiments";
import { type ExperimentId, type Share, SHARES } from "@/lib/telemetry/contract/experiments";

import styles from "./behaviour.module.scss";

const QUESTIONS = {
  stop: {
    title: "Stop this experiment?",
    text: "Everyone goes back to the usual version, and starting again begins from zero.",
    yes: "Stop",
  },
  ship: {
    title: "Give everyone the new version?",
    text: "That includes people with tracking off. It ends the experiment.",
    yes: "Give it to everyone",
  },
};

export function ExperimentControls({
  id,
  status,
  hasRun,
}: {
  id: ExperimentId;
  status: "OFF" | "RUNNING" | "ON";
  hasRun: boolean;
}) {
  const router = useRouter();
  const { ask } = useMessages();
  const [share, setShare] = useState<Share>(100);
  const [saving, setSaving] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const busy = saving || refreshing;

  async function send(change: ExperimentAction) {
    if (change.action !== "start" && !(await ask(QUESTIONS[change.action]))) return;
    setSaving(true);
    setError(null);
    try {
      await requestApi(`/api/admin/experiments/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(change),
      });
      startRefresh(() => router.refresh());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t save that. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={styles.foot}>
      <div className={styles.controls}>
        {status === "RUNNING" ? null : (
          <>
            <SegmentedControl
              label="How many people take part"
              value={String(share)}
              onChange={(value) => setShare(Number(value) as Share)}
              options={SHARES.map((value) => ({ value: String(value), label: `${value}%` }))}
            />
            <Button size="sm" disabled={busy} onClick={() => void send({ action: "start", share })}>
              {hasRun ? "Start again" : "Start"}
            </Button>
          </>
        )}
        {status === "OFF" ? null : (
          <Button size="sm" disabled={busy} onClick={() => void send({ action: "stop" })}>
            {status === "ON" ? "Turn off for everyone" : "Stop"}
          </Button>
        )}
        {status === "ON" || !hasRun ? null : (
          <Button size="sm" disabled={busy} onClick={() => void send({ action: "ship" })}>
            Give everyone the new version
          </Button>
        )}
      </div>
      {error ? (
        <p className="inline-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
