"use client";

import { useState } from "react";

import { Button } from "@/components/ui";
import { signInWithPasskey } from "@/lib/auth/client";

import styles from "./auth.module.scss";

export function SignInForm({ label }: { label: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signIn() {
    setBusy(true);
    setError(null);
    try {
      await signInWithPasskey();
      // Now signed in, this page sends the person on to where they were going.
      window.location.reload();
    } catch (cause) {
      setError((cause as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant="primary" className={styles.wide} disabled={busy} onClick={signIn}>
        {busy ? "Waiting for your passkey…" : label}
      </Button>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}
