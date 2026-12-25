import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";

import type { PlatformEvent } from "@contract/schema";

import { createGatewayClient } from "./simulator/client";
import { DAY, simulate } from "./simulator/simulate";

// ─── The whole platform, end to end ─────────────────────────────────────────
// Needs it running (npm run telemetry:up) and replaces the simulated data. Checks the
// promises that unit tests can't: nothing lost, nothing counted twice, even when a
// part is killed halfway.

const { values } = parseArgs({
  options: {
    people: { type: "string", default: "300" },
    days: { type: "string", default: "28" },
  },
});

const gateway = createGatewayClient();
const compose = (...args: string[]) => {
  const result = spawnSync("docker", ["compose", ...args], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`docker compose ${args[0]}: ${result.stderr}`);
  return result.stdout.trim();
};
/** Asks ClickHouse directly, so that the answer doesn't depend on the gateway. */
const ask = (sql: string) =>
  compose(
    "exec",
    "-T",
    "clickhouse",
    "sh",
    "-c",
    `clickhouse-client --user writer --password "$CLICKHOUSE_WRITER_PASSWORD" --query "${sql}"`
  );

let failures = 0;
function check(what: string, actual: unknown, expected: unknown) {
  const ok = String(actual) === String(expected);
  if (!ok) failures += 1;
  console.log(`${ok ? "✓" : "✗"} ${what}${ok ? "" : `: expected ${expected}, got ${actual}`}`);
}

async function settled() {
  for (let quiet = 0; quiet < 3; await sleep(500)) {
    quiet = (await gateway.status()).waiting === 0 ? quiet + 1 : 0;
  }
  return gateway.status();
}

async function sendAll(events: PlatformEvent[], halfway?: () => void) {
  const batches = Array.from({ length: Math.ceil(events.length / 1_000) }, (_, i) =>
    events.slice(i * 1_000, (i + 1) * 1_000)
  );
  let next = 0;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (next < batches.length) {
        const index = next++;
        if (index === Math.floor(batches.length / 2)) halfway?.();
        await gateway.send(batches[index]);
      }
    })
  );
}

const now = Date.now();
const events = [
  ...simulate({
    seed: 7,
    people: Number(values.people),
    days: Number(values.days),
    end: Math.floor(now / DAY) * DAY,
  }),
].flatMap((day) => day.events);
const people = new Set(events.map((event) => event.actor));

const liveBefore = ask("SELECT count() FROM bi_live.events");
await settled();
await gateway.reset();

let startedAt = performance.now();
await sendAll(events, () => {
  console.log("  (killing the sink halfway)");
  compose("kill", "sink");
});
compose("start", "sink");
let status = await settled();
const seconds = (performance.now() - startedAt) / 1000;
console.log(
  `  ${events.length} events in ${seconds.toFixed(1)} s, with the sink killed on the way`
);
check("nothing lost and nothing doubled", status.events, events.length);
check("everybody is there", status.people, people.size);

await sendAll(events.slice(0, 5_000));
status = await settled();
check("sending events again changes nothing", status.events, events.length);

const saved = events.filter((e) => e.name === "form_step" && e.props.step === "submitted");
check(
  "columns hold what was sent",
  ask(
    "SELECT count(), min(at) = fromUnixTimestamp64Milli(toInt64(" +
      Math.min(...saved.map((e) => e.at)) +
      ")) FROM bi_sim.events FINAL WHERE name = 'form_step' AND target = 'goal' AND detail = 'submitted'"
  ),
  `${saved.length}\t1`
);

const [actor] = people;
const theirs = events.filter((event) => event.actor === actor);
await gateway.erase([actor]);
await sendAll(theirs);
status = await settled();
check(
  "a deleted person is gone, and late copies don't bring them back",
  status.events,
  events.length - theirs.length
);

const unreadable = status.deadLetters;
compose("exec", "-T", "redpanda", "sh", "-c", "echo nonsense | rpk topic produce events.sim.v1");
status = await settled();
check("an unreadable message is set aside", status.deadLetters, unreadable + 1);
check("and doesn't stop the rest", status.events, events.length - theirs.length);

ask("SYSTEM REFRESH VIEW bi_sim.daily_refresh");
ask("SYSTEM WAIT VIEW bi_sim.daily_refresh");
check(
  "daily totals add up",
  ask("SELECT sum(events) FROM bi_sim.daily FINAL"),
  events.length - theirs.length
);

check(
  "real people's data was never touched",
  ask("SELECT count() FROM bi_live.events"),
  liveBefore
);

startedAt = performance.now();
ask("SELECT path, count(), uniqExact(actor) FROM bi_sim.events FINAL GROUP BY path");
console.log(`  a question about every event took ${Math.round(performance.now() - startedAt)} ms`);
console.log(
  spawnSync(
    "docker",
    ["stats", "--no-stream", "--format", "  {{.Name}}: {{.MemUsage}}, {{.CPUPerc}}"],
    { encoding: "utf8" }
  ).stdout
);

if (failures > 0) {
  console.error(`${failures} failed`);
  process.exitCode = 1;
}
