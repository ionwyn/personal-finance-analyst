import { setTimeout as sleep } from "node:timers/promises";

import { EVENT_VERSION, type UsageEventName, type UsageEventProps } from "@contract/events";

import { derivedTopic, type QueuedEvent } from "../platform";
import { createGatewayClient } from "../simulator/client";
import { createRandom } from "../simulator/random";
import type { AlertMinute, Visit } from "../store";
import { check, compose, eventually, finish } from "./harness";
import * as recount from "./recount-live";

// ─── Live processing, end to end ────────────────────────────────────────────
// Needs `npm run telemetry:up -- --live`. Gives Flink a dataset of its own, in which
// events arrive late, twice and in the wrong order, and kills both halves of Flink on
// the way. What comes out has to equal a recount that sees everything at once.

const MINUTE = 60_000;
const dataset = `test-${Date.now().toString(36)}` as "sim";
const topics = [
  `events.${dataset}.v1`,
  ...(["visits", "alerts", "profiles"] as const).map((kind) => derivedTopic(kind, dataset)),
];
const seed = Number(process.argv[2] ?? Date.now() % 1_000_000);
const random = createRandom(seed);
const start = Math.floor(Date.now() / MINUTE) * MINUTE - 6 * 60 * MINUTE;

// ─── Making the events ──────────────────────────────────────────────────────

const messages: QueuedEvent[] = [];
type Who = { actor: string; session: string; path: string };

function add<N extends UsageEventName>(
  { actor, session, path }: Who,
  at: number,
  delay: number,
  name: N,
  props: UsageEventProps[N]
) {
  const event: QueuedEvent = {
    id: random.uuid(),
    v: EVENT_VERSION,
    actor,
    session,
    seq: 0,
    at: Math.round(at),
    device: "phone",
    name,
    path,
    props,
    received: Math.round(at + delay),
  };
  messages.push(event);
  // A browser that didn't hear back sends the same event again.
  if (random.chance(0.05)) {
    messages.push({ ...event, received: event.received + random.int(1, 10 * MINUTE) });
  }
}

/** Mostly at once, sometimes late, and now and then too late to be waited for. */
const delay = () => {
  const luck = random.next();
  if (luck < 0.85) return random.int(10, 3_000);
  return luck < 0.99 ? random.int(3_000, 14 * MINUTE) : random.int(16 * MINUTE, 40 * MINUTE);
};

for (let person = 0; person < 80; person += 1) {
  const actor = random.uuid();
  let at = start + random.int(0, 30 * MINUTE);
  for (let visit = 0; visit < random.int(1, 3); visit += 1) {
    const tabs = Array.from({ length: random.int(1, 3) }, () => random.hex(32));
    for (let step = 0; step < random.int(2, 12); step += 1) {
      const who = {
        actor,
        session: tabs[random.int(0, tabs.length - 1)],
        path: random.chance(0.5) ? "/app" : "/app/accounts",
      };
      const seconds = random.int(5, 200);
      add(who, at, delay(), "page_view", {});
      if (random.chance(0.2)) add(who, at + 2_000, delay(), "dead_click", { on: "other" });
      at += seconds * 1000;
      add(who, at, delay(), "page_left", { seconds, scroll: 50 });
    }
    // Just under half an hour is the same visit, just over it is a new one.
    at += random.chance(0.4) ? 30 * MINUTE - 5_000 : 30 * MINUTE + 5_000;
  }
}

/** Errors on Planning go from 1% to 35% for ten minutes. Pay Cycles is always a bit bad. */
const incident = { from: start + 75 * MINUTE, to: start + 85 * MINUTE };
const crowd = Array.from({ length: 40 }, () => ({ actor: random.uuid(), session: random.hex(32) }));
for (let at = start; at < start + 100 * MINUTE; at += random.int(1_000, 8_000)) {
  const person = crowd[random.int(0, crowd.length - 1)];
  const quick = () => random.int(10, 3_000);
  const isPlan = random.chance(0.5);
  const who = { ...person, path: isPlan ? "/app/plan" : "/app/cycles" };
  add(who, at, quick(), "page_view", {});
  const broken = isPlan && at >= incident.from && at < incident.to;
  if (random.chance(broken ? 0.35 : 0.01))
    add(who, at + 500, quick(), "error_seen", { kind: "server" });
  if (!isPlan && random.chance(0.05)) add(who, at + 700, quick(), "rage_click", { on: "other" });
}

// Time only moves on for Flink when something newer happens. These people arrive much
// later and tell it that everything above is over.
const later = Array.from({ length: 60 }, () => {
  const at = start + 5 * 60 * MINUTE;
  return { ...messages[0], id: random.uuid(), actor: random.uuid(), at, received: at };
});

messages.sort((a, b) => a.received - b.received);
const outOfOrder = messages.filter((message, i) => i > 0 && message.at < messages[i - 1].at).length;
const expectedVisits = recount.visits(messages);
const tooLate = messages.filter((m) => m.received - m.at > 15 * MINUTE).length;
console.log(
  `  seed ${seed}, ${messages.length} messages: ${outOfOrder} out of order, ${tooLate} too late, ` +
    `${messages.length - new Set(messages.map((m) => m.id)).size} sent twice`
);

// ─── Through Flink ──────────────────────────────────────────────────────────

const send = (list: QueuedEvent[]) =>
  compose(
    [
      "exec",
      "-T",
      "redpanda",
      "rpk",
      "topic",
      "produce",
      topics[0],
      "-z",
      "zstd",
      "-f",
      "%k\t%v\n",
    ],
    list.map((message) => `${message.actor}\t${JSON.stringify(message)}\n`).join("")
  );
const read = <T>(kind: "visits" | "alerts"): T[] =>
  compose(
    ["exec", "-T", "redpanda", "rpk", "topic", "consume", derivedTopic(kind, dataset)].concat(
      "-o",
      ":end",
      "-f",
      "%v\\n"
    )
  )
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
const checkpoints = () =>
  Number(
    compose([
      "exec",
      "-T",
      "flink",
      "sh",
      "-c",
      `find /data/checkpoints/${dataset} -name _metadata | wc -l`,
    ])
  );
/** One line each, in a fixed order, so that two lists can be compared as text. */
const lines = (rows: object[]) => [...new Set(rows.map((row) => JSON.stringify(row)))].sort();

compose(["exec", "-T", "redpanda", "rpk", "topic", "create", topics[0], "-p", "6"]);
compose(["exec", "-T", "redpanda", "rpk", "topic", "create", ...topics.slice(1), "-p", "1"]);
compose(["exec", "-T", "flink", "/opt/telemetry/submit.sh", dataset]);

const part = Math.floor(messages.length / 3);
send(messages.slice(0, part));
await eventually(checkpoints, (count) => count > 0, 60);
console.log("  (killing the half that does the work)");
compose(["kill", "flink-worker"]);
send(messages.slice(part, 2 * part));
compose(["start", "flink-worker"]);
await eventually(checkpoints, (count) => count > 1, 60);
// Without a manager, the worker carries on for some seconds. Taking both away is what
// makes it start again from what it had saved.
console.log("  (killing all of it)");
compose(["kill", "flink", "flink-worker"]);
send(messages.slice(2 * part));
send(later);
compose(["start", "flink", "flink-worker"]);

const wanted = lines(expectedVisits);
const found = await eventually(
  () => read<Visit>("visits"),
  (rows) => lines(rows).length >= wanted.length,
  150
);
check(
  "carried on from a checkpoint",
  compose(["logs", "flink"]).includes(`${dataset} carries on from`),
  true
);
check("every visit is right", lines(found).join("\n"), wanted.join("\n"));
console.log(
  `  ${wanted.length} visits, ${expectedVisits.filter((visit) => visit.tabs > 1).length} with several tabs; ` +
    `${found.length - lines(found).length} written twice after the crashes`
);

const round = (rows: AlertMinute[]) =>
  lines(rows.map((row) => ({ ...row, usual: row.usual.toFixed(6) })));
const alerts = read<AlertMinute>("alerts");
for (const path of ["/app/plan", "/app/cycles"]) {
  check(
    `alerts for ${path}`,
    round(alerts.filter((alert) => alert.path === path)).join("\n"),
    round(recount.alerts(messages, path)).join("\n")
  );
}
const first = Math.min(...alerts.filter((a) => a.path === "/app/plan").map((a) => a.minute));
console.log(`  noticed the incident ${(first - incident.from) / MINUTE} minutes after it began`);

compose(["exec", "-T", "flink", "/opt/telemetry/submit.sh", "--stop", dataset]);
compose(["exec", "-T", "redpanda", "rpk", "topic", "delete", ...topics]);

// ─── Who is here now, from the gateway to Valkey ────────────────────────────

const gateway = createGatewayClient();
const path = "/app/calculator";
const visitors = Array.from({ length: 12 }, () => random.uuid());
const arrive = (actors: string[]) =>
  gateway.send(
    actors.map((actor) => ({
      id: random.uuid(),
      v: EVENT_VERSION,
      actor,
      session: random.hex(32),
      seq: 0,
      at: Date.now(),
      device: "desktop",
      name: "page_view",
      path,
      props: {},
    }))
  );
const here = async () =>
  (await gateway.ask("live", { to: Date.now() })).pages.find((page) => page.path === path)
    ?.people ?? 0;

const before = Number(await here());
const sentAt = Date.now();
await arrive(visitors);
check(
  "everyone who just arrived is seen",
  await eventually(here, (n) => Number(n) >= before + 12, 90),
  before + 12
);
console.log(`  after ${((Date.now() - sentAt) / 1000).toFixed(1)} s`);

await gateway.erase([visitors[0]]);
check("a deleted person is gone at once", await here(), before + 11);
await arrive([visitors[0]]);
await sleep(8_000);
check("and doesn't come back", await here(), before + 11);
check(
  "live processing is reported as on",
  (await gateway.ask("live", { to: Date.now() })).processing,
  true
);
finish();
