import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";

import { EXPERIMENT_IDS, SIMULATED_RUN } from "@contract/experiments";
import { type FunnelStep, periodStart } from "@contract/queries";
import type { PlatformEvent } from "@contract/schema";

import { createGatewayClient } from "../simulator/client";
import { DAY, simulate } from "../simulator/simulate";
import { GOAL_FUNNEL } from "../simulator/world";
import { ask, check, compose, finish } from "./harness";
import * as recount from "./recount";
import * as recountPredictions from "./recount-predictions";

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
/** Not Math.min(...), which can't take this many. */
const earliest = (list: PlatformEvent[]) =>
  list.reduce((first, event) => Math.min(first, event.at), Infinity);

await settled();
await gateway.reset();

let startedAt = performance.now();
await sendAll(events, () => {
  console.log("  (killing the sink halfway)");
  compose(["kill", "sink"]);
});
compose(["start", "sink"]);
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
      earliest(saved) +
      ")) FROM bi_sim.events FINAL WHERE name = 'form_step' AND target = 'goal' AND detail = 'submitted'"
  ),
  `${saved.length}\t1`
);

// ─── Every dashboard's answer, against a recount in plain TypeScript ─────────
const same = (what: string, actual: unknown, expected: unknown) =>
  check(what, JSON.stringify(actual), JSON.stringify(expected));
const byPath = <T extends { path: string }>(list: T[]) =>
  [...list].sort((a, b) => (a.path < b.path ? -1 : 1));

const period = { days: 28, to: Math.floor(now / DAY) * DAY };
const overview = await gateway.ask("overview", period);
same(
  "overview",
  { current: overview.current, previous: overview.previous, daily: overview.daily },
  recount.overview(events, period)
);
same(
  "friction",
  byPath((await gateway.ask("friction", period)).pages),
  byPath(recount.friction(events, period))
);
same(
  "retention",
  (await gateway.ask("retention", { ...period, days: 56 })).cohorts,
  recount.retention(events, { ...period, days: 56 })
);

const budgets = await gateway.ask("journeys", { ...period, path: "/app/budgets" });
const expectedJourneys = recount.journeys(events, period, "/app/budgets");
for (const side of ["before", "after"] as const) {
  same(
    `journeys, ${side}`,
    byPath(budgets[side].map(({ path, visits }) => ({ path, visits }))),
    byPath([...expectedJourneys[side]].map(([path, visits]) => ({ path, visits })))
  );
}

const steps: Partial<FunnelStep>[] = [
  { name: "page_view", path: "/app/budgets" },
  { name: "feature_used", target: "goal.new" },
  { name: "form_step", target: "goal", detail: "started" },
  { name: "form_step", target: "goal", detail: "submitted" },
];
const wide = { ...period, days: Number(values.days) };
const funnel = await gateway.ask("funnel", {
  ...wide,
  steps: steps as FunnelStep[],
  withinHours: 24,
});
same("funnel", funnel, recount.funnel(events, wide, steps, 24));
const share = (step: number) => Number(funnel.steps[step]) / Number(funnel.steps[step - 1]);
const near = (value: number, planted: number, margin: number) =>
  Math.abs(value - planted) <= margin ? planted : value.toFixed(3);
check("the planted drop is there", near(share(2), GOAL_FUNNEL.starts, 0.06), GOAL_FUNNEL.starts);

const everything = { run: SIMULATED_RUN, from: earliest(events), to: now, now };
for (const experiment of EXPERIMENT_IDS) {
  const params = { ...everything, experiment };
  same(
    `experiment ${experiment}`,
    await gateway.ask("experiment", params),
    recount.experiment(events, params)
  );
}

// Rounded, because adding up in another order changes the last digits.
const rounded = (value: unknown) =>
  JSON.parse(JSON.stringify(value), (_, v) => (typeof v === "number" ? Number(v.toFixed(6)) : v));
{
  const { weights, ...found } = await gateway.ask("leaving", { to: now });
  check("there is a model for leaving", weights !== null, true);
  same(
    "who may leave",
    rounded(found),
    rounded(recountPredictions.leaving(events, now, weights ?? []))
  );
  const { model = 0, guess = 0 } = found.test ?? {};
  console.log(`  ranks two people right: ${model.toFixed(3)}, a simple guess: ${guess.toFixed(3)}`);
  check("it beats a simple guess on weeks it hasn't seen", model > guess, true);
}
{
  const { weights, ...found } = await gateway.ask("nextTool", { to: now });
  same(
    "which tool comes next",
    rounded(found),
    rounded(recountPredictions.nextTool(events, now, { weights, tools: found.tools }))
  );
  console.log(`  suggestions: ${JSON.stringify(found.test)}`);
  const { model = 0, popular = 0 } = found.test ?? {};
  check("it's no worse than suggesting what's popular", Number(model) >= Number(popular), true);
}

const features = await gateway.ask("features", period);
const recent = events.filter((e) => e.at >= periodStart(period) && e.at < period.to);
const filtered = recent.filter((event) => event.props.feature === "transactions.filter");
const { uses, people: users } = features.items.find((item) => item.id === "transactions.filter")!;
check(
  "features",
  `${uses} ${users}`,
  `${filtered.length} ${new Set(filtered.map((event) => event.actor)).size}`
);
check("pipeline", (await gateway.ask("pipeline", { to: Date.now() })).events, events.length);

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
compose(["exec", "-T", "redpanda", "rpk", "topic", "produce", "events.sim.v1"], "nonsense\n");
status = await settled();
check("an unreadable message is set aside", status.deadLetters, unreadable + 1);
check("and doesn't stop the rest", status.events, events.length - theirs.length);

ask("SYSTEM REFRESH VIEW bi_sim.daily_refresh");
ask("SYSTEM WAIT VIEW bi_sim.daily_refresh");
// Only what was counted just now. The hourly count may have run before the person above was
// deleted, and totals outlive people.
check(
  "daily totals add up",
  ask(`SELECT sum(events) FROM bi_sim.daily FINAL
       WHERE computed = (SELECT max(computed) FROM bi_sim.daily)`),
  events.length - theirs.length
);

check(
  "nobody made up is among the real people",
  ask("SELECT count() FROM bi_live.events WHERE actor IN (SELECT actor FROM bi_sim.events)"),
  0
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

finish();
