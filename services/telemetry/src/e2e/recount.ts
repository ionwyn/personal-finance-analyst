import { DAY_MS } from "@contract/events";
import {
  experimentInfo,
  type ExperimentId,
  JUDGED_AFTER_DAYS,
  SLOW_LOAD_MS,
  type Variant,
} from "@contract/experiments";
import { type FunnelStep, periodStart, type QueryResults } from "@contract/queries";
import type { PlatformEvent } from "@contract/schema";

import { fillDays, reachedSteps, retentionTable } from "../queries/shape";

// ─── The same answers, worked out the slow way ──────────────────────────────
// Only for tests. Goes through every event in plain TypeScript, so that a mistake in
// the SQL shows up as a difference.

type Period = { days: number; to: number };
type Test = (event: PlatformEvent) => boolean;

const people = (events: PlatformEvent[]) => new Set(events.map((event) => event.actor)).size;
const visits = (events: PlatformEvent[]) => new Set(events.map((event) => event.session)).size;
const during = (events: PlatformEvent[], from: number, to: number) =>
  events.filter((event) => event.at >= from && event.at < to);
const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10);

function groupBy<T, K>(items: T[], key: (item: T) => K) {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const k = key(item);
    const group = groups.get(k);
    if (group) group.push(item);
    else groups.set(k, [item]);
  }
  return groups;
}

/** Everybody's first event, whenever that was. */
function firstSeen(all: PlatformEvent[]) {
  const first = new Map<string, number>();
  for (const { actor, at } of all) first.set(actor, Math.min(first.get(actor) ?? Infinity, at));
  return first;
}

export function overview(all: PlatformEvent[], period: Period) {
  const from = periodStart(period);
  const before = from - period.days * DAY_MS;
  const first = firstSeen(all);
  const seconds = { now: [] as number[], earlier: [] as number[] };
  for (const visit of groupBy(during(all, before, period.to), (event) => event.session).values()) {
    const started = Math.min(...visit.map((event) => event.at));
    const active = visit.reduce((sum, event) => sum + Number(event.props.seconds ?? 0), 0);
    seconds[started >= from ? "now" : "earlier"].push(active);
  }
  const middle = (list: number[]) => list.sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;
  const totals = (start: number, end: number) => {
    const events = during(all, start, end);
    return {
      people: people(events),
      sessions: visits(events),
      events: events.length,
      returning: people(events.filter((event) => first.get(event.actor)! < start)),
      secondsPerSession: middle(start === from ? seconds.now : seconds.earlier),
    };
  };
  const now = during(all, from, period.to);
  return {
    current: totals(from, period.to),
    previous: totals(before, from),
    daily: fillDays(
      [...groupBy(now, (event) => dayOf(event.at))].map(([day, events]) => ({
        day,
        people: people(events),
        sessions: visits(events),
      })),
      { from, to: period.to },
      { people: 0, sessions: 0 }
    ),
  };
}

export function friction(all: PlatformEvent[], period: Period): QueryResults["friction"]["pages"] {
  const events = during(all, periodStart(period), period.to);
  return [...groupBy(events, (event) => event.path)].map(([path, list]) => {
    const count = (test: Test) => list.filter(test).length;
    const readings = list
      .filter((event) => event.name === "web_vital" && event.props.metric === "LCP")
      .map((event) => Number(event.props.value))
      .sort((a, b) => a - b);
    return {
      path,
      people: people(list),
      views: count((event) => event.name === "page_view"),
      rageClicks: count((event) => event.name === "rage_click"),
      deadClicks: count((event) => event.name === "dead_click"),
      errors: count((event) => event.name === "error_seen"),
      lcp: readings.length > 0 ? readings[Math.floor(readings.length * 0.75)] : null,
    };
  });
}

export function journeys(all: PlatformEvent[], period: Period, path: string) {
  const views = during(all, periodStart(period), period.to).filter((e) => e.name === "page_view");
  const before = new Map<string, number>();
  const after = new Map<string, number>();
  const add = (side: Map<string, number>, page = "") => side.set(page, (side.get(page) ?? 0) + 1);
  for (const visit of groupBy(views, (event) => event.session).values()) {
    visit.sort((a, b) => a.seq - b.seq);
    visit.forEach((view, i) => {
      if (view.path !== path) return;
      add(before, visit[i - 1]?.path);
      add(after, visit[i + 1]?.path);
    });
  }
  return { before, after };
}

export function retention(all: PlatformEvent[], period: Period) {
  const from = periodStart(period);
  const first = [...firstSeen(all)].filter(([, at]) => dayOf(at) >= dayOf(from));
  const firstDay = new Map(first.map(([actor, at]) => [actor, Date.parse(dayOf(at))]));
  const joined = groupBy(first, ([, at]) => dayOf(at));

  const returned = new Map<string, Set<string>>();
  const today = Date.parse(dayOf(period.to));
  for (const { actor, at } of all) {
    const start = firstDay.get(actor);
    if (start === undefined || at >= period.to) continue;
    const week = Math.floor((at - start) / (7 * DAY_MS));
    if (start + 7 * (week + 1) * DAY_MS > today) continue;
    const monday = dayOf(start - ((new Date(start).getUTCDay() + 6) % 7) * DAY_MS);
    const key = `${monday}/${week}`;
    returned.set(key, (returned.get(key) ?? new Set()).add(actor));
  }
  return retentionTable(
    [...joined]
      .map(([day, list]) => ({ first: day, people: list.length }))
      .sort((a, b) => a.first.localeCompare(b.first)),
    [...returned].map(([key, actors]) => {
      const [cohort, week] = key.split("/");
      return { cohort, week: Number(week), people: actors.size };
    }),
    period.to
  );
}

export function funnel(
  all: PlatformEvent[],
  period: Period,
  steps: Partial<FunnelStep>[],
  withinHours: number
) {
  const matches = (event: PlatformEvent, step: Partial<FunnelStep>) => {
    const { feature, form, step: detail = "" } = event.props;
    return (
      event.name === step.name &&
      (!step.target || step.target === (feature ?? form)) &&
      (!step.detail || step.detail === detail) &&
      (!step.path || step.path === event.path)
    );
  };
  const events = during(all, periodStart(period), period.to);
  const rows = [...groupBy(events, (event) => event.actor).values()].flatMap((mine) => {
    mine.sort((a, b) => a.at - b.at || a.seq - b.seq);
    const starts = mine.filter((event) => matches(event, steps[0]));
    if (starts.length === 0) return [];
    // The best try counts, whichever start it began from.
    const reached = starts.map((start) => {
      let step = 1;
      for (const event of mine) {
        if (event.at <= start.at || event.at > start.at + withinHours * 3_600_000) continue;
        if (step < steps.length && matches(event, steps[step])) step += 1;
      }
      return step;
    });
    return [{ device: starts[0].device, reached: Math.max(...reached), people: 1 }];
  });
  return reachedSteps(rows, steps.length);
}

export function experiment(
  all: PlatformEvent[],
  params: { experiment: ExperimentId; run: number; from: number; to: number; now: number }
): QueryResults["experiment"] {
  const goal = experimentInfo(params.experiment).reached;
  const isGoal = (event: PlatformEvent) =>
    event.name === goal.name &&
    (!goal.path || event.path === goal.path) &&
    (!goal.target || Object.values(event.props)[0] === goal.target) &&
    (!goal.detail || Object.values(event.props)[1] === goal.detail);
  const { firstOn } = goal;
  const empty = () => ({ people: 0, judged: 0, reached: 0, errors: 0, slow: 0 });
  const variants = { usual: empty(), new: empty() };
  let mixed = 0;

  for (const mine of groupBy(all, (event) => event.actor).values()) {
    const seen = during(mine, params.from, params.to)
      .filter(
        ({ name, props }) =>
          name === "experiment_seen" &&
          props.experiment === params.experiment &&
          props.run === params.run
      )
      .sort((a, b) => a.at - b.at);
    if (seen.length === 0) continue;
    if (new Set(seen.map((event) => event.props.variant)).size > 1) {
      mixed += 1;
      continue;
    }
    const count = variants[seen[0].props.variant as Variant];
    count.people += 1;
    const since = seen[0].at;
    const week = since + JUDGED_AFTER_DAYS * DAY_MS;
    if (week > params.now) continue;
    const after = during(mine, since, week);
    count.judged += 1;
    const before = new Set(mine.filter((e) => isGoal(e) && e.at < since).map((e) => e.path));
    const isNew = (e: PlatformEvent) => firstOn!.includes(e.path) && !before.has(e.path);
    count.reached += Number(after.some((e) => isGoal(e) && (!firstOn || isNew(e))));
    count.errors += Number(after.some((event) => event.name === "error_seen"));
    count.slow += Number(
      after.some(({ props }) => props.metric === "LCP" && Number(props.value) > SLOW_LOAD_MS)
    );
  }
  return { variants, mixed };
}
