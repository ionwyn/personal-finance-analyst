import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { isEditableTarget, navEntriesFor, type NavAudience } from "./nav-items";

/** Long enough to look up the next key in the menu. */
const SEQUENCE_TIMEOUT_MS = 2000;

/**
 * GitHub/Linear-style "G then <key>" navigation. Plain letter keys never clash
 * with browser-reserved chords (Ctrl/⌘+digit switches tabs in every major
 * browser on Windows and macOS), so it behaves the same on both platforms.
 * Returns whether G was just pressed, so the menu can show which keys come next.
 */
export function useGoShortcuts({ mode, isStaff }: NavAudience) {
  const router = useRouter();
  const [isWaiting, setIsWaiting] = useState(false);

  useEffect(() => {
    const targets = new Map(
      navEntriesFor({ mode, isStaff })
        .filter((e) => e.goKey)
        .map((e) => [e.goKey as string, e.href])
    );
    let timer: number | undefined;
    const wait = () => {
      timer = window.setTimeout(stop, SEQUENCE_TIMEOUT_MS);
      setIsWaiting(true);
    };
    const stop = () => {
      window.clearTimeout(timer);
      timer = undefined;
      setIsWaiting(false);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;
      const key = e.key.toLowerCase();

      if (timer !== undefined) {
        stop();
        const href = targets.get(key);
        if (href) {
          e.preventDefault();
          router.push(href as never);
        }
        return;
      }
      if (key === "g" && !e.shiftKey) wait();
    };

    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      stop();
    };
  }, [mode, isStaff, router]);

  return isWaiting;
}
