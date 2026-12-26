import { setTimeout as sleep } from "node:timers/promises";

import type { createGatewayClient } from "./client";
import { createCrowd, isIncident } from "./crowd";
import { LIVE_INCIDENT } from "./world";

const BATCH = 1_000;

/** Sends what a made-up crowd does, as it happens, until stopped with Ctrl+C. */
export async function simulateNow(gateway: ReturnType<typeof createGatewayClient>, size: number) {
  const start = Date.now();
  const crowd = createCrowd({ seed: start % 2 ** 31, size, start });
  let running = true;
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, () => (running = false));

  console.log(
    `About ${size} people are using the app at any moment. Stop with Ctrl+C.\n` +
      `${LIVE_INCIDENT.path} breaks after ${LIVE_INCIDENT.after} minutes, for ${LIVE_INCIDENT.lasts} minutes.`
  );
  let broken = false;
  let sent = 0;
  while (running) {
    const events = crowd.until(Date.now());
    for (let i = 0; i < events.length; i += BATCH) await gateway.send(events.slice(i, i + BATCH));
    sent += events.length;
    if (isIncident(start, Date.now()) !== broken) {
      broken = !broken;
      console.log(`${LIVE_INCIDENT.path} ${broken ? "just broke" : "works again"}.`);
    }
    await sleep(1_000);
  }
  console.log(`Sent ${sent.toLocaleString("en")} events.`);
}
