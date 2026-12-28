"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useConfirmIdentity } from "@/components/actions/confirm-identity";
import { useMessages } from "@/components/actions/messages";
import { createPasskey } from "@/lib/auth/client";
import { requestApi } from "@/lib/client-api";

type Passkey = { id: string; name: string };

/** Changing passkeys and the recovery code, for setup and for Settings → Security. */
export function useSignInMethods() {
  const router = useRouter();
  const { ask } = useMessages();
  const confirmThen = useConfirmIdentity();
  /** Only here right after it's made. It can't be read again. */
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** True when the change was made. */
  async function run(action: () => Promise<Response | void>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      if ((await confirmThen(action)) === null) return false;
      router.refresh();
      return true;
    } catch (cause) {
      setError((cause as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return {
    code,
    busy,
    error,
    makeCode: () =>
      run(async () => {
        const response = await requestApi("/api/auth/recovery-code", { method: "POST" });
        setCode(((await response.json()) as { code: string }).code);
      }),
    addPasskey: () => run(() => createPasskey({ signIn: false })),
    renamePasskey: ({ id }: Passkey, name: string) =>
      run(() =>
        requestApi(`/api/auth/passkeys/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name }),
        })
      ),
    removePasskey: async ({ id, name }: Passkey) => {
      const sure = await ask({
        title: `Remove "${name}"?`,
        text: "It stops working for signing in, and you'll be signed out everywhere else.",
        yes: "Remove",
        danger: true,
      });
      if (!sure) return false;
      return run(() => requestApi(`/api/auth/passkeys/${id}`, { method: "DELETE" }));
    },
  };
}
