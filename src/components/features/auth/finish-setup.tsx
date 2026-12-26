"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui";
import { createPasskey, signInWithPasskey } from "@/lib/auth/client";
import { ApiError, requestApi } from "@/lib/client-api";

import styles from "./auth.module.scss";

type Action = () => Promise<void>;

/** The recovery code and the passkeys: what someone needs to never be locked out. */
export function FinishSetup({
  codeMadeOn,
  passkeys,
}: {
  /** Null when there is no recovery code yet. */
  codeMadeOn: string | null;
  passkeys: { id: string; name: string; addedOn: string }[];
}) {
  const router = useRouter();
  const [code, setCode] = useState<string | null>(null);
  const [saved, setSaved] = useState(codeMadeOn !== null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Waiting for the person to confirm it's them, after which it runs. */
  const [held, setHeld] = useState<{ action: Action } | null>(null);

  async function run(action: Action) {
    setBusy(true);
    setError(null);
    try {
      await action();
      setHeld(null);
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === "PASSKEY_REQUIRED") setHeld({ action });
      else setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const makeCode = () =>
    run(async () => {
      const response = await requestApi("/api/auth/recovery-code", { method: "POST" });
      setCode(((await response.json()) as { code: string }).code);
      setSaved(false);
    });

  const addPasskey = () =>
    run(async () => {
      await createPasskey({ signIn: false });
      router.refresh();
    });

  const removePasskey = (passkey: { id: string; name: string }) => {
    if (!window.confirm(`Remove "${passkey.name}"? You'll be signed out everywhere else.`)) return;
    void run(async () => {
      await requestApi(`/api/auth/passkeys/${passkey.id}`, { method: "DELETE" });
      router.refresh();
    });
  };

  return (
    <>
      <div className={styles.step}>
        <h2>1. Save your recovery code</h2>
        {code ? (
          <>
            <p>
              This is shown once. Keep it somewhere other than where your passkey is kept, such as
              on paper. It lets you back in if you lose your passkeys.
            </p>
            <output className={styles.code}>{code}</output>
            <div className={styles.actions}>
              <Button size="sm" onClick={() => void navigator.clipboard?.writeText(code)}>
                Copy
              </Button>
            </div>
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={saved}
                onChange={(event) => setSaved(event.target.checked)}
              />
              I&rsquo;ve saved it
            </label>
          </>
        ) : (
          <>
            <p>
              {codeMadeOn
                ? `You have one, made on ${codeMadeOn}. Making a new one stops the old one from working.`
                : "It lets you back in if you lose your passkeys. Each code works once."}
            </p>
            <div className={styles.actions}>
              <Button
                variant={codeMadeOn ? "default" : "primary"}
                disabled={busy}
                onClick={makeCode}
              >
                {codeMadeOn ? "Make a new code" : "Show my recovery code"}
              </Button>
            </div>
          </>
        )}
      </div>

      <div className={styles.step}>
        <h2>2. Check your passkeys</h2>
        <p>
          Two are safer than one. Keep the second somewhere else, such as on a security key, and
          remove any on a device you no longer have.
        </p>
        <ul className={styles.passkeys}>
          {passkeys.map((passkey) => (
            <li key={passkey.id}>
              <span>
                {passkey.name} <span className={styles.added}>added {passkey.addedOn}</span>
              </span>
              {passkeys.length > 1 ? (
                <Button size="sm" disabled={busy} onClick={() => removePasskey(passkey)}>
                  Remove
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        <div className={styles.actions}>
          <Button disabled={busy} onClick={addPasskey}>
            Add another passkey
          </Button>
        </div>
      </div>

      {held ? (
        <div role="alert" className={styles.form}>
          <p>Confirm it&rsquo;s you to continue.</p>
          <Button
            variant="primary"
            className={styles.wide}
            disabled={busy}
            onClick={() =>
              run(async () => {
                await signInWithPasskey();
                await held.action();
              })
            }
          >
            Confirm with your passkey
          </Button>
        </div>
      ) : null}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className={styles.step}>
        <p>
          If you use the installed app on this device, open it and unlock it with the same passkey.
        </p>
        <Button
          variant="primary"
          className={styles.wide}
          disabled={!saved}
          onClick={() => window.location.assign("/app")}
        >
          Open the app
        </Button>
      </div>
    </>
  );
}
