import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";

import type { PlatformEvent } from "@contract/schema";

import { createGatewayClient } from "./client";
import { simulateNow } from "./live";
import { DAY, simulate } from "./simulate";

// ─── Made-up people, for learning and for testing ───────────────────────────
// They use the same front door as the app, with their own key, and end up in their
// own database. See world.ts for how they behave.

const { values } = parseArgs({
  options: {
    people: { type: "string", default: "3000" },
    days: { type: "string", default: "84" },
    seed: { type: "string", default: "1" },
    /** Adds to the simulated data instead of replacing it. */
    keep: { type: "boolean", default: false },
    /** Adds people who are here now, until stopped. */
    live: { type: "boolean", default: false },
    /** With --live: how many are here at any time. */
    at: { type: "string", default: "150" },
  },
});

const gateway = createGatewayClient();

if (values.live) {
  await simulateNow(gateway, Number(values.at));
  process.exit(0);
}

const BATCH = 1_000;
/** Requests on their way at once. */
const PARALLEL = 4;

const waitUntilStored = async () => {
  for (;;) {
    const status = await gateway.status();
    if (status.waiting === 0) return status;
    await sleep(500);
  }
};

const now = Date.now();
const end = Math.floor(now / DAY) * DAY + DAY;
const options = {
  seed: Number(values.seed),
  people: Number(values.people),
  days: Number(values.days),
  end,
  until: now,
};

if (!values.keep) {
  await waitUntilStored();
  await gateway.reset();
}

const startedAt = performance.now();
let sent = 0;
let waiting: PlatformEvent[] = [];
const onTheWay = new Set<Promise<void>>();

async function send(events: PlatformEvent[]) {
  if (onTheWay.size >= PARALLEL) await Promise.race(onTheWay);
  const request: Promise<void> = gateway.send(events).finally(() => onTheWay.delete(request));
  onTheWay.add(request);
  sent += events.length;
}

for (const { events } of simulate(options)) {
  waiting = waiting.concat(events);
  while (waiting.length >= BATCH) {
    await send(waiting.slice(0, BATCH));
    waiting = waiting.slice(BATCH);
  }
}
if (waiting.length > 0) await send(waiting);
await Promise.all(onTheWay);
const sendSeconds = (performance.now() - startedAt) / 1000;

const status = await waitUntilStored();
const allSeconds = (performance.now() - startedAt) / 1000;

console.log(
  [
    `Sent ${sent.toLocaleString("en")} events in ${sendSeconds.toFixed(1)} s.`,
    `All of them were readable after ${allSeconds.toFixed(1)} s.`,
    `Stored: ${status.events.toLocaleString("en")} events from ${status.people.toLocaleString("en")} people.`,
  ].join("\n")
);
// The sink stores before it saves its progress, so an empty queue means everything is in.
if (!values.keep && status.events !== sent) {
  console.error("These should be equal. Something was lost or counted twice.");
  process.exitCode = 1;
}
