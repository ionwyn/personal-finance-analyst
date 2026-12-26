"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

import { RecoveryCode } from "@/components/features/auth/recovery-code";
import { useSignInMethods } from "@/components/features/auth/use-sign-in-methods";
import { LocalTime } from "@/components/shared/local-time";
import { Button, Input, Panel } from "@/components/ui";
import type { SecurityOverview } from "@/lib/auth/overview";

import { ErrorLine } from "./settings-form";
import styles from "./settings.module.scss";

type Passkey = SecurityOverview["passkeys"][number];

function PasskeyRow({
  passkey,
  isOnly,
  busy,
  onRename,
  onRemove,
}: {
  passkey: Passkey;
  isOnly: boolean;
  busy: boolean;
  onRename: (name: string) => Promise<boolean>;
  onRemove: () => void;
}) {
  /** The name being typed, or null when it isn't being changed. */
  const [draft, setDraft] = useState<string | null>(null);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (draft && (await onRename(draft))) setDraft(null);
  }

  if (draft !== null) {
    return (
      <form className={styles.row} onSubmit={save}>
        <Input
          autoFocus
          required
          maxLength={60}
          aria-label={`New name for ${passkey.name}`}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <div className={styles.rowControl}>
          <Button type="submit" size="sm" variant="primary" disabled={busy}>
            Save
          </Button>
          <Button size="sm" onClick={() => setDraft(null)}>
            Cancel
          </Button>
        </div>
      </form>
    );
  }
  return (
    <div className={styles.row}>
      <div className={styles.rowLabel}>
        <div className={styles.rowTitle}>{passkey.name}</div>
        <div className={styles.rowDesc}>Added {passkey.addedOn}</div>
      </div>
      <div className={styles.rowControl}>
        <Button size="sm" disabled={busy} onClick={() => setDraft(passkey.name)}>
          Rename
        </Button>
        <Button
          size="sm"
          variant="danger"
          disabled={busy || isOnly}
          title={isOnly ? "Add another passkey before you remove this one" : undefined}
          onClick={onRemove}
        >
          Remove
        </Button>
      </div>
    </div>
  );
}

/** Settings → Security: how you sign in, where you're signed in, and what happened lately. */
export function SecuritySection({ codeMadeOn, passkeys, devices, events }: SecurityOverview) {
  const { code, busy, error, ...change } = useSignInMethods();

  return (
    <div className={styles.stack}>
      <ErrorLine error={error} />

      <Panel title="Passkeys">
        {passkeys.map((passkey) => (
          <PasskeyRow
            key={passkey.id}
            passkey={passkey}
            isOnly={passkeys.length === 1}
            busy={busy}
            onRename={(name) => change.renamePasskey(passkey, name)}
            onRemove={() => void change.removePasskey(passkey)}
          />
        ))}
        <div className={styles.row}>
          <div className={styles.rowLabel}>
            <div className={styles.rowDesc}>
              Two are safer than one. Keep the second somewhere else, such as on a security key, and
              remove any on a device you no longer have.
            </div>
          </div>
          <div className={styles.rowControl}>
            <Button size="sm" disabled={busy} onClick={() => void change.addPasskey()}>
              Add a passkey
            </Button>
          </div>
        </div>
      </Panel>

      <Panel title="Recovery code">
        {code ? (
          <div className={styles.newCode}>
            <RecoveryCode code={code} />
          </div>
        ) : (
          <div className={styles.row}>
            <div className={styles.rowLabel}>
              <div className={styles.rowTitle}>
                {codeMadeOn ? `Made ${codeMadeOn}` : "You don’t have one"}
              </div>
              <div className={styles.rowDesc}>
                It lets you back in if you lose your passkeys, and works once.
                {codeMadeOn ? " Making a new one stops the old one from working." : null}
              </div>
            </div>
            <div className={styles.rowControl}>
              <Button size="sm" disabled={busy} onClick={() => void change.makeCode()}>
                {codeMadeOn ? "Make a new code" : "Make a code"}
              </Button>
            </div>
          </div>
        )}
      </Panel>

      <Panel title="Where you’re signed in">
        {devices.map((device) => (
          <div key={device.id} className={styles.row}>
            <div className={styles.rowLabel}>
              <div className={styles.rowTitle}>{device.name}</div>
              <div className={styles.rowDesc}>
                Passkey used <LocalTime at={device.signedInAt} /> · Last active{" "}
                <LocalTime at={device.lastActiveAt} />
              </div>
            </div>
            {device.isThisOne ? (
              <div className={styles.rowControl}>
                <span className={styles.rowDesc}>This device</span>
              </div>
            ) : null}
          </div>
        ))}
        <p className="foot-note">
          <span>
            Something you don&rsquo;t recognise? Remove any passkey that isn&rsquo;t yours, then{" "}
            <Link href="/app/settings?s=data">sign out everywhere in Data &amp; Account</Link>.
          </span>
        </p>
      </Panel>

      <Panel title="Recent activity">
        {events.map((event) => (
          <div key={event.id} className={styles.row}>
            <div className={styles.rowLabel}>
              <div className={styles.rowTitle}>{event.label}</div>
              <div className={styles.rowDesc}>{event.detail}</div>
            </div>
            <div className={styles.rowControl}>
              <span className={styles.rowDesc}>
                <LocalTime at={event.at} />
              </span>
            </div>
          </div>
        ))}
      </Panel>
    </div>
  );
}
