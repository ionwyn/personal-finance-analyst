/** Reading counts as use, so time keeps running this long after the last movement. */
const ACTIVE_FOR_MS = 30_000;

/** Counts time spent using a page, not time it was left open. */
export function createActiveTimer(activeForMs = ACTIVE_FOR_MS) {
  let last: number | null = null;
  let total = 0;
  const settle = (now: number) => {
    if (last !== null) total += Math.min(Math.max(now - last, 0), activeForMs);
  };
  return {
    /** The person moved, typed, clicked or scrolled. */
    active(now: number) {
      settle(now);
      last = now;
    },
    /** The tab is hidden. */
    pause(now: number) {
      settle(now);
      last = null;
    },
    /** Whole seconds since this was last asked. */
    take(now: number) {
      settle(now);
      if (last !== null) last = now;
      const seconds = Math.round(total / 1000);
      total = 0;
      return seconds;
    },
  };
}

/** What counts as using a page. */
export const ACTIVITY_EVENTS = ["pointermove", "pointerdown", "keydown", "wheel", "touchmove"];
