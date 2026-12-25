import type { UsageEventName, UsageEventProps } from "@/lib/telemetry/events";
import { normalizePath } from "@/lib/telemetry/paths";

type QueuedEvent = { name: UsageEventName; path: string; props: object };

const ENDPOINT = "/api/telemetry";
const FLUSH_AFTER_MS = 5_000;
const MAX_BATCH = 20;

let enabled = false;
let queue: QueuedEvent[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let sessionId = "";

/** A random id that lives as long as this tab. It is never stored on the device. */
function currentSession() {
  sessionId ||= crypto.randomUUID();
  return sessionId;
}

export const isTrackingEnabled = () => enabled;

/** Turning it off also drops whatever was waiting to be sent. */
export function setTrackingEnabled(next: boolean) {
  enabled = next;
  if (!next) dropQueue();
}

export function dropQueue() {
  queue = [];
}

export function track<N extends UsageEventName>(name: N, props: UsageEventProps[N]) {
  if (!enabled) return;
  queue.push({ name, props, path: normalizePath(window.location.pathname) });
  if (queue.length >= MAX_BATCH) flush();
  else timer ??= setTimeout(() => flush(), FLUSH_AFTER_MS);
}

/**
 * Fire and forget. Losing a usage event must never affect what the user is doing.
 * `leaving` is for a page that's about to go away, where no answer can be read.
 */
export function flush(leaving = false) {
  if (timer) clearTimeout(timer);
  timer = null;
  if (queue.length === 0) return;
  const body = JSON.stringify({ sessionId: currentSession(), events: queue.splice(0, MAX_BATCH) });
  if (leaving && navigator.sendBeacon?.(ENDPOINT, new Blob([body], { type: "application/json" }))) {
    return;
  }
  fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: true,
  })
    .then((response) => {
      // They turned it off on another device.
      if (response.status === 403) setTrackingEnabled(false);
    })
    .catch(() => undefined);
}
