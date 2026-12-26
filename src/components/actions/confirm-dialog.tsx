"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { signInWithPasskey } from "@/lib/auth/client";

import styles from "./confirm-dialog.module.scss";

export function ConfirmDialog({ onAnswer }: { onAnswer: (confirmed: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => dialog.current?.showModal(), []);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await signInWithPasskey();
      onAnswer(true);
    } catch (cause) {
      setError((cause as Error).message);
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby="confirm-title"
      aria-describedby="confirm-text"
      onClose={() => onAnswer(false)}
    >
      <h2 id="confirm-title">Confirm it&rsquo;s you</h2>
      <p id="confirm-text">
        This needs your passkey. You won&rsquo;t be asked again for five minutes.
      </p>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className={styles.actions}>
        <Button onClick={() => onAnswer(false)}>Cancel</Button>
        {/* Safari shows the prompt only after a click or a tap, so it can't open by itself. */}
        <Button variant="primary" autoFocus disabled={busy} onClick={confirm}>
          Use your passkey
        </Button>
      </div>
    </dialog>
  );
}
