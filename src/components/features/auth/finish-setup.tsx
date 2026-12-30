"use client";

import { useState } from "react";

import { Button } from "@/components/ui";
import type { SignInMethods } from "@/lib/auth/overview";

import styles from "./auth.module.scss";
import { RecoveryCode } from "./recovery-code";
import { useSignInMethods } from "./use-sign-in-methods";

/** The recovery code and the passkeys: what someone needs to never be locked out. */
export function FinishSetup({ codeMadeOn, passkeys }: SignInMethods) {
  const { code, busy, error, makeCode, addPasskey, removePasskey } = useSignInMethods();
  const [saved, setSaved] = useState(codeMadeOn !== null);

  return (
    <>
      <div className={styles.step}>
        <h2>1. Save your recovery code</h2>
        {code ? (
          <>
            <RecoveryCode code={code} />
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
                onClick={async () => {
                  if (await makeCode()) setSaved(false);
                }}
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
                <Button size="sm" disabled={busy} onClick={() => void removePasskey(passkey)}>
                  Remove
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        <div className={styles.actions}>
          <Button disabled={busy} onClick={() => void addPasskey()}>
            Add another passkey
          </Button>
        </div>
      </div>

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
          onClick={() => window.location.replace("/app")}
        >
          Open the app
        </Button>
      </div>
    </>
  );
}
