"use client";

import Link from "next/link";
import { useState } from "react";

import { describeRecipients, useTelemetry } from "@/components/telemetry/telemetry-provider";
import { Button } from "@/components/ui";

import styles from "./usage-invitation.module.scss";

/**
 * Asks once whether usage may be recorded. Both answers look the same on purpose,
 * and ignoring it leaves tracking off.
 */
export function UsageInvitation() {
  const { invite, recipients, decide } = useTelemetry();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  if (!invite) return null;

  async function answer(enabled: boolean) {
    setBusy(true);
    setError(false);
    try {
      await decide(enabled, "invitation");
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={`panel ${styles.invitation}`} aria-label="Usage tracking">
      <div className={styles.text}>
        <strong>May the app record how you use it?</strong>
        <p>
          It would note which pages and features you use, for how long, and where things go wrong or
          load slowly, to help improve them. That includes trying two versions of something, and
          suggesting features you haven&rsquo;t used. Never amounts, merchants, holdings or anything
          you type. {describeRecipients(recipients)} It&rsquo;s off unless you turn it on.{" "}
          <Link href="/app/settings?s=data#usage-tracking">See exactly what&rsquo;s recorded</Link>
        </p>
        {error ? (
          <p className="inline-error" role="alert">
            Couldn&rsquo;t save that. Tracking is still off. Try again.
          </p>
        ) : null}
      </div>
      <div className={styles.actions}>
        <Button size="sm" disabled={busy} onClick={() => answer(false)}>
          No thanks
        </Button>
        <Button size="sm" disabled={busy} onClick={() => answer(true)}>
          Turn on
        </Button>
      </div>
    </section>
  );
}
