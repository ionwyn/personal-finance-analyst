import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { isEditableTarget, navEntriesFor, type NavAudience } from "./nav-items";

const SEQUENCE_TIMEOUT_MS = 1200;

/**
 * GitHub/Linear-style "G then <key>" navigation. Plain letter keys never clash
 * with browser-reserved chords (Ctrl/⌘+digit switches tabs in every major
 * browser on Windows and macOS), so it behaves the same on both platforms.
 */
export function useGoShortcuts({ mode, isStaff }: NavAudience) {
  const router = useRouter();

  useEffect(() => {
    const targets = new Map(
      navEntriesFor({ mode, isStaff })
        .filter((e) => e.goKey)
        .map((e) => [e.goKey as string, e.href])
    );
    let pendingUntil = 0;

    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;
      const key = e.key.toLowerCase();

      if (Date.now() < pendingUntil) {
        pendingUntil = 0;
        const href = targets.get(key);
        if (href) {
          e.preventDefault();
          router.push(href as never);
        }
        return;
      }
      if (key === "g" && !e.shiftKey) pendingUntil = Date.now() + SEQUENCE_TIMEOUT_MS;
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, isStaff, router]);
}
