"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui";
import { createPasskey } from "@/lib/auth/client";
import { requestApi } from "@/lib/client-api";

import styles from "./auth.module.scss";

/** Checks the setup link, then creates the passkey it allows. */
export function SetupForm() {
  const [email, setEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const checked = useRef(false);

  useEffect(() => {
    async function check() {
      const token = window.location.hash.slice(1) || undefined;
      // Off the address bar and out of the history before anything else happens.
      if (token) window.history.replaceState(null, "", window.location.pathname);
      setEmail(null);
      setError(null);
      try {
        const response = await requestApi("/api/auth/setup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });
        setEmail(((await response.json()) as { email: string }).email);
      } catch (cause) {
        setError((cause as Error).message);
      }
    }

    if (!checked.current) void check();
    checked.current = true;
    // Opening a second link in the same tab only changes the part after "#".
    const onHashChange = () => {
      if (window.location.hash) void check();
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      await createPasskey({ signIn: true });
      window.location.replace("/setup/finish");
    } catch (cause) {
      setError((cause as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      {email ? (
        <>
          <p>
            Create a passkey for <strong>{email}</strong>. It uses Face ID, a fingerprint or this
            device&rsquo;s passcode, and there is no password to remember.
          </p>
          <Button variant="primary" className={styles.wide} disabled={busy} onClick={create}>
            {busy ? "Waiting for your device…" : "Create a passkey"}
          </Button>
        </>
      ) : error ? null : (
        <p role="status">Checking your link…</p>
      )}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}
