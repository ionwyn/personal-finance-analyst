"use client";

import { useState, type FormEvent } from "react";

import { Button, Input } from "@/components/ui";
import { requestApi } from "@/lib/client-api";

import styles from "./auth.module.scss";

export function RecoverForm() {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await requestApi("/api/auth/recover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      window.location.replace("/setup");
    } catch (cause) {
      setError((cause as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <Input
        required
        aria-label="Recovery code"
        placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
        className={styles.codeInput}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        maxLength={100}
        value={code}
        onChange={(event) => setCode(event.target.value)}
      />
      <Button type="submit" variant="primary" className={styles.wide} disabled={busy}>
        {busy ? "Checking…" : "Continue"}
      </Button>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}
