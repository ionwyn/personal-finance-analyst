import {
  type Device,
  EVENT_VERSION,
  MAX_BATCH,
  SESSION_IDLE_MS,
  type UsageEventName,
  type UsageEventProps,
} from "@/lib/telemetry/contract/events";
import { isPrivatePage, normalizePath } from "@/lib/telemetry/contract/paths";
import type { BrowserEvent } from "@/lib/telemetry/contract/schema";

// ─── Sending usage events from the browser ──────────────────────────────────
// Nothing here is ever kept on the device: closing the tab forgets it all. Events
// are sent at least once. Each has its own id, so the server can store it once.

const ENDPOINT = "/api/telemetry";
const FLUSH_AFTER_MS = 10_000;
const MAX_RETRY_MS = 5 * 60_000;
/** Without this, one request that never ends would block all the ones after it. */
const GIVE_UP_AFTER_MS = 20_000;
/** Enough for a long spell offline. After that the oldest are dropped. */
const MAX_WAITING = 500;

let enabled = false;
let queue: BrowserEvent[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let sending = false;
let failures = 0;
/** Goes up when the queue is dropped, so a batch that fails afterwards isn't put back. */
let generation = 0;
let session = { id: "", seq: 0, lastAt: 0 };

export const isTrackingEnabled = () => enabled;

/** Turning it off also drops whatever was waiting to be sent. */
export function setTrackingEnabled(next: boolean) {
  enabled = next;
  if (!next) dropQueue();
}

export function dropQueue() {
  queue = [];
  generation += 1;
  failures = 0;
  // A new session too, so nothing recorded later continues one that was deleted.
  session = { id: "", seq: 0, lastAt: 0 };
  if (timer) clearTimeout(timer);
  timer = null;
}

export function track<N extends UsageEventName>(
  name: N,
  props: UsageEventProps[N],
  pathname: string = window.location.pathname
) {
  if (!enabled || isPrivatePage(pathname)) return;
  const now = Date.now();
  if (!session.id || now - session.lastAt > SESSION_IDLE_MS) {
    session = { id: crypto.randomUUID(), seq: 0, lastAt: now };
  }
  session.lastAt = now;
  queue.push({
    id: crypto.randomUUID(),
    seq: session.seq++,
    at: now,
    session: session.id,
    name,
    path: normalizePath(pathname),
    props,
  });
  if (queue.length > MAX_WAITING) queue.shift();
  if (queue.length >= MAX_BATCH && failures === 0) flush();
  else schedule();
}

function schedule() {
  // Waits longer after each failure, and not the same time in every tab.
  const wait =
    failures === 0
      ? FLUSH_AFTER_MS
      : Math.min(FLUSH_AFTER_MS * 2 ** failures, MAX_RETRY_MS) * (0.5 + Math.random() / 2);
  timer ??= setTimeout(flush, wait);
}

function deviceKind(): Device {
  if (window.innerWidth < 760) return "phone";
  return window.matchMedia("(pointer: coarse)").matches ? "tablet" : "desktop";
}

const encode = (events: BrowserEvent[]) =>
  JSON.stringify({ v: EVENT_VERSION, device: deviceKind(), sentAt: Date.now(), events });

/** Sends one batch at a time, so that events arrive in order. Never throws. */
export function flush() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (sending || queue.length === 0) return;

  const batch = queue.splice(0, MAX_BATCH);
  const sentIn = generation;
  const putBack = () => {
    if (sentIn !== generation) return;
    failures += 1;
    queue = [...batch, ...queue].slice(-MAX_WAITING);
  };

  sending = true;
  fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: encode(batch),
    keepalive: true,
    signal: AbortSignal.timeout(GIVE_UP_AFTER_MS),
  })
    .then(({ status }) => {
      // Signed out, or they turned it off on another device.
      if (status === 401 || status === 403) setTrackingEnabled(false);
      else if (status === 429 || status >= 500) putBack();
      // Anything else won't go better a second time.
      else failures = 0;
    })
    .catch(putBack)
    .finally(() => {
      sending = false;
      if (queue.length >= MAX_BATCH && failures === 0) flush();
      else if (queue.length > 0) schedule();
    });
}

/** Sends everything while the page is going away, when no answer can be read. */
export function flushOnLeave() {
  while (queue.length > 0) {
    const batch = queue.splice(0, MAX_BATCH);
    const body = new Blob([encode(batch)], { type: "application/json" });
    if (navigator.sendBeacon?.(ENDPOINT, body)) continue;
    // Browsers limit how much can be sent this way. The rest goes if the tab comes back.
    queue = [...batch, ...queue];
    schedule();
    return;
  }
}
