import type { ClickTarget, ScrollDepth } from "@/lib/telemetry/contract/events";

// ─── Working out what happened ──────────────────────────────────────────────
// The rules behind the browser tracker, kept apart from the page itself so they can
// be tested. capture.ts feeds them.

/** How far down the page the bottom of the screen has reached, in quarters. */
export function scrollDepth(bottom: number, pageHeight: number): ScrollDepth {
  if (pageHeight <= 0) return 100;
  // A few pixels short of the end is the end.
  const quarters = Math.floor(((bottom + 4) / pageHeight) * 4);
  return (Math.min(Math.max(quarters, 0), 4) * 25) as ScrollDepth;
}

const RESPONSE_WITHIN_MS = 1_000;
const SAME_SPOT_PX = 30;
const RAGE_CLICKS = 3;

type Click = {
  x: number;
  y: number;
  on: ClickTarget;
  /** Something should happen: it's a button, or it looks like one. */
  promising: boolean;
};

/**
 * Notices clicks that the page ignores. One is a dead click; three in the same spot
 * is a rage click. Quick clicks that do something, such as stepping through months,
 * are neither.
 */
export function createClickJudge(
  report: (signal: "dead_click" | "rage_click", on: ClickTarget) => void
) {
  let pending: (Click & { count: number }) | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function settle(judge: boolean) {
    if (timer) clearTimeout(timer);
    timer = null;
    const click = pending;
    pending = null;
    if (!judge || !click) return;
    if (click.count >= RAGE_CLICKS) report("rage_click", click.on);
    else if (click.promising) report("dead_click", click.on);
  }

  return {
    click(click: Click) {
      const again =
        pending !== null && Math.hypot(click.x - pending.x, click.y - pending.y) <= SAME_SPOT_PX;
      if (!again) settle(true);
      pending = { ...click, count: again && pending ? pending.count + 1 : 1 };
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => settle(true), RESPONSE_WITHIN_MS);
    },
    /** The page changed, so the click did something. */
    responded: () => settle(false),
    waiting: () => pending !== null,
  };
}
