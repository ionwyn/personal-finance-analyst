import { useSyncExternalStore } from "react";

type NavigatorWithUAData = Navigator & { userAgentData?: { platform?: string } };

/** Apple platforms use ⌘ for app shortcuts; everything else (Windows, Linux, ChromeOS) uses Ctrl. */
export function isApplePlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as NavigatorWithUAData;
  const platform = nav.userAgentData?.platform || nav.platform || nav.userAgent;
  return /mac|iphone|ipad|ipod/i.test(platform);
}

/** True for the platform's primary shortcut modifier (⌘ on Mac, Ctrl elsewhere) with no Alt/Shift. */
export function isModShortcut(e: KeyboardEvent, key: string): boolean {
  if (e.altKey || e.shiftKey) return false;
  const mod = isApplePlatform() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  return mod && e.key.toLowerCase() === key;
}

const noopSubscribe = () => () => {};

/**
 * Label for the shortcut modifier. Renders null on the server and first client
 * pass (useSyncExternalStore's server snapshot) so hydration never mismatches.
 */
export function useModKeyLabel(): "⌘" | "Ctrl" | null {
  return useSyncExternalStore(
    noopSubscribe,
    () => (isApplePlatform() ? "⌘" : "Ctrl"),
    () => null
  );
}
