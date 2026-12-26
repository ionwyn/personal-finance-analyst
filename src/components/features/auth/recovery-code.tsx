"use client";

import { Button } from "@/components/ui/button";

import styles from "./auth.module.scss";

/** A recovery code that was just made. */
export function RecoveryCode({ code }: { code: string }) {
  return (
    <>
      <p>
        This is shown once. Keep it somewhere other than where your passkey is kept, such as on
        paper. It lets you back in if you lose your passkeys.
      </p>
      <output className={styles.code}>{code}</output>
      <div className={styles.actions}>
        <Button size="sm" onClick={() => void navigator.clipboard?.writeText(code)}>
          Copy
        </Button>
      </div>
    </>
  );
}
