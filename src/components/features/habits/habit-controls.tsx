"use client";

import { Download } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { useDownload } from "@/components/actions/confirm-identity";
import { useMessages } from "@/components/actions/messages";
import { Button, Panel, Switch } from "@/components/ui";
import { requestApi } from "@/lib/client-api";

import styles from "./habits.module.scss";

export function HabitControls({
  on,
  since,
  hasRecords,
}: {
  on: boolean;
  since: string | null;
  hasRecords: boolean;
}) {
  const router = useRouter();
  const { ask } = useMessages();
  const [refreshing, startRefresh] = useTransition();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { download, error: downloadError } = useDownload();

  async function run(init: RequestInit, failure: string) {
    if (saving || refreshing) return;
    setSaving(true);
    setError(null);
    try {
      await requestApi("/api/habits", init);
      startRefresh(() => router.refresh());
    } catch {
      setError(failure);
    } finally {
      setSaving(false);
    }
  }

  const toggle = (next: boolean) =>
    run(
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ on: next }),
      },
      `Couldn’t save that. Habits are still ${next ? "off" : "on"}. Try again.`
    );

  async function erase() {
    const sure = await ask({
      title: "Delete everything on this page?",
      text: "That includes the decisions you wrote down. It can’t be undone.",
      yes: "Delete",
      danger: true,
    });
    if (sure) void run({ method: "DELETE" }, "Couldn’t delete it. Try again.");
  }

  return (
    <Panel title={on ? "Your records" : "See how you invest"}>
      {on ? null : (
        <p className={styles.text}>
          Do you look at your portfolio more when it falls? How much do you read before you buy? Are
          you right as often as you feel sure? Turn this on and the app keeps the notes to answer
          that.
        </p>
      )}
      <div className={styles.control}>
        <Switch isSelected={on} onChange={toggle}>
          {on ? `On since ${since}` : "Turn on habits"}
        </Switch>
        {hasRecords ? (
          <div className={styles.actions}>
            <Button
              size="sm"
              icon={<Download size={11} />}
              onClick={() => void download("/api/habits/export")}
            >
              Download
            </Button>
            <Button size="sm" disabled={saving || refreshing} onClick={erase}>
              Delete everything
            </Button>
          </div>
        ) : null}
      </div>
      <p className={styles.text}>While it’s on, this is saved:</p>
      <ul className={styles.saved}>
        <li>When you open your portfolio</li>
        <li>Which stocks’ pages you open there, and how long you use them</li>
        <li>What you add to or remove from the watchlist</li>
        <li>The decisions you write down</li>
      </ul>
      <p className={styles.text}>
        It stays in this app’s database, and nobody else can open it in the app: not the owner, not
        anyone who shares your workspace. It isn’t part of usage tracking or of the workspace’s
        backup file.
        {on ? " Turning it off stops recording and keeps what you have." : null}
      </p>
      {(error ?? downloadError) ? (
        <p className="inline-error" role="alert">
          {error ?? downloadError}
        </p>
      ) : null}
    </Panel>
  );
}
