"use client";

import dynamic from "next/dynamic";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";

import { ApiError, requestApi } from "@/lib/client-api";

// This is mounted on every page, so the passkey code only loads when it's needed.
const ConfirmDialog = dynamic(() => import("./confirm-dialog").then((m) => m.ConfirmDialog), {
  ssr: false,
});

type ConfirmThen = <T>(action: () => Promise<T>) => Promise<T | null>;

const ConfirmContext = createContext<ConfirmThen | null>(null);

/**
 * Runs an action. When the server wants a fresh passkey first, this asks for it and then
 * runs the action again. Null means the person closed the dialog and nothing happened.
 */
export function useConfirmIdentity(): ConfirmThen {
  const confirmThen = useContext(ConfirmContext);
  if (!confirmThen) throw new Error("Use this inside ConfirmIdentityProvider.");
  return confirmThen;
}

export function ConfirmIdentityProvider({ children }: { children: ReactNode }) {
  const [answer, setAnswer] = useState<((confirmed: boolean) => void) | null>(null);
  /** Shared, so two actions waiting at once need only one confirmation. */
  const asking = useRef<Promise<boolean> | null>(null);

  const confirmThen = useCallback<ConfirmThen>(async (action) => {
    try {
      return await action();
    } catch (cause) {
      if (!(cause instanceof ApiError) || cause.code !== "PASSKEY_REQUIRED") throw cause;
    }
    asking.current ??= new Promise<boolean>((resolve) => setAnswer(() => resolve)).finally(() => {
      asking.current = null;
      setAnswer(null);
    });
    return (await asking.current) ? action() : null;
  }, []);

  return (
    <ConfirmContext.Provider value={confirmThen}>
      {children}
      {answer ? <ConfirmDialog onAnswer={answer} /> : null}
    </ConfirmContext.Provider>
  );
}

/** Downloads are ordinary links, which can't ask for a passkey, so this checks first. */
export function useDownload() {
  const confirmThen = useConfirmIdentity();
  const [error, setError] = useState<string | null>(null);

  /** True when the download started. */
  async function download(href: string): Promise<boolean> {
    setError(null);
    try {
      if (!(await confirmThen(() => requestApi("/api/auth/fresh")))) return false;
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : "Couldn't start the download. Try again."
      );
      return false;
    }
    const link = document.createElement("a");
    link.href = href;
    link.download = "";
    document.body.append(link);
    link.click();
    link.remove();
    return true;
  }

  return { download, error };
}
