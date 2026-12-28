"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { requestApi } from "@/lib/client-api";

import styles from "./messages.module.scss";

// This is mounted on every page, so the dialog only loads when there's a question.
const QuestionDialog = dynamic(() => import("./question-dialog").then((m) => m.QuestionDialog), {
  ssr: false,
});

/** Long enough to read the message, notice a mistake and reach the button. */
const SHOWN_FOR_MS = 8000;

export type Question = {
  title: string;
  /** What will happen, one paragraph each. */
  text?: string | string[];
  /** The button that says yes. Name what it does: "Unlink", not "OK". */
  yes: string;
  /** Colours the button as a warning, for what can't be undone. */
  danger?: boolean;
  /** Leaves out Cancel, for something people only need to know. */
  onlyYes?: boolean;
};

type Removal = {
  /** What people read, such as "Rent deleted". */
  text: string;
  /** Where to send the DELETE. */
  url: string;
  /** Puts it back on the screen: taken back, or it couldn't be deleted. */
  restore: () => void;
};

type Messages = {
  /** Asks before something that can't be undone. True means go ahead. */
  ask: (question: Question) => Promise<boolean>;
  /** A short message that goes away by itself. */
  say: (text: string) => void;
  /** Deletes something after a few seconds in which it can be taken back. Hide it yourself first. */
  removeWithUndo: (removal: Removal) => void;
};

const MessagesContext = createContext<Messages | null>(null);

export function useMessages(): Messages {
  const messages = useContext(MessagesContext);
  if (!messages) throw new Error("Use this inside MessagesProvider.");
  return messages;
}

type Toast = { id: number; text: string; removal?: Removal };

/**
 * What still has to be deleted, kept by the tab. The browser can drop a request sent while a page is
 * being replaced (it does when the offline worker is running), and then the next page sends it.
 */
const unfinished = {
  KEY: "unfinished-removal",
  read() {
    try {
      return sessionStorage.getItem(this.KEY);
    } catch {
      return null; // Storage can be blocked. Then the request alone has to do.
    }
  },
  keep(url: string) {
    try {
      sessionStorage.setItem(this.KEY, url);
    } catch {}
  },
  clear(url: string) {
    // Something else may have been deleted since.
    if (this.read() === url) sessionStorage.removeItem(this.KEY);
  },
};

export function MessagesProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [asked, setAsked] = useState<{ question: Question; answer: (yes: boolean) => void } | null>(
    null
  );
  const [toast, setToast] = useState<Toast | null>(null);
  /** Hovering or tabbing to the message stops the clock, so nobody has to race it. */
  const [held, setHeld] = useState(false);
  const waiting = useRef<Removal | null>(null);
  const lastId = useRef(0);

  const show = useCallback((text: string, removal?: Removal) => {
    lastId.current += 1;
    setHeld(false);
    setToast({ id: lastId.current, text, removal });
  }, []);

  const finishRemoval = useCallback(() => {
    const removal = waiting.current;
    waiting.current = null;
    if (!removal) return;
    // `keepalive` lets the request finish when the tab is being closed.
    requestApi(removal.url, { method: "DELETE", keepalive: true })
      .then(() => {
        unfinished.clear(removal.url);
        router.refresh();
      })
      .catch((cause: unknown) => {
        unfinished.clear(removal.url);
        removal.restore();
        show(cause instanceof Error ? cause.message : "Couldn't delete it. Try again.");
      });
  }, [router, show]);

  const messages = useMemo<Messages>(
    () => ({
      ask: (question) =>
        new Promise<boolean>((resolve) => {
          setAsked({
            question,
            answer: (yes) => {
              setAsked(null);
              resolve(yes);
            },
          });
        }),
      say: (text) => {
        finishRemoval();
        show(text);
      },
      removeWithUndo: (removal) => {
        finishRemoval();
        waiting.current = removal;
        unfinished.keep(removal.url);
        show(removal.text, removal);
      },
    }),
    [finishRemoval, show]
  );

  useEffect(() => {
    if (!toast || held) return;
    const timer = setTimeout(() => {
      setToast(null);
      finishRemoval();
    }, SHOWN_FOR_MS);
    return () => clearTimeout(timer);
  }, [toast, held, finishRemoval]);

  // Someone who deletes something and closes the page meant it.
  useEffect(() => {
    window.addEventListener("pagehide", finishRemoval);
    return () => window.removeEventListener("pagehide", finishRemoval);
  }, [finishRemoval]);

  useEffect(() => {
    const url = unfinished.read();
    if (!url) return;
    requestApi(url, { method: "DELETE" })
      .then(() => router.refresh())
      // Already gone, or no longer theirs to delete.
      .catch(() => undefined)
      .finally(() => unfinished.clear(url));
    // Only what an earlier page left behind, so once.
  }, [router]);

  function undo() {
    if (waiting.current) {
      waiting.current.restore();
      unfinished.clear(waiting.current.url);
      waiting.current = null;
    }
    setToast(null);
  }

  return (
    <MessagesContext.Provider value={messages}>
      {children}
      {asked ? <QuestionDialog question={asked.question} onAnswer={asked.answer} /> : null}
      {/* Always there, because screen readers only announce changes inside something they know. */}
      <div className={styles.toasts} role="status">
        {toast ? (
          <div
            key={toast.id}
            className={styles.toast}
            onPointerEnter={() => setHeld(true)}
            onPointerLeave={() => setHeld(false)}
            onFocus={() => setHeld(true)}
            onBlur={() => setHeld(false)}
          >
            <span>{toast.text}</span>
            {toast.removal ? (
              <button type="button" className={styles.undo} onClick={undo}>
                Undo
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </MessagesContext.Provider>
  );
}
