import {
  DAY_MS as DAY,
  type Device,
  EVENT_VERSION,
  type ScrollDepth,
  SCROLL_DEPTHS,
  type UsageEventName,
  type UsageEventProps,
} from "@contract/events";
import { assignVariant } from "@contract/assign";
import { type ExperimentId, SIMULATED_RUN } from "@contract/experiments";
import type { FeatureId } from "@contract/registry";
import type { PlatformEvent } from "@contract/schema";
import { suggestTool, TIP_AFTER, TOOLS } from "@contract/tools";

import { createRandom, type Random } from "./random";
import {
  BASELINE,
  DEVICE_SHARE,
  GOAL_FUNNEL,
  GOAL_IDEAS_SAVE_MORE,
  GOAL_KEEPS_PEOPLE,
  HOURS,
  type PagePath,
  pageInfo,
  PAGES_PER_SESSION,
  type PersonaId,
  PERSONAS,
  TIP_OPENS,
  WEEKDAY,
} from "./world";

export { DAY };

export type Person = {
  id: string;
  persona: PersonaId;
  /** The device they use most. */
  device: Device;
  /** Counted in days from the start of the simulation. */
  joined: number;
  left: number | null;
  triedGoal: boolean;
  savedGoalOn: number | null;
  visits: number;
  /** Pages they have ever opened. */
  opened: Set<string>;
  sawTip: boolean;
  random: Random;
};

export type SimulationOptions = {
  seed: number;
  people: number;
  days: number;
  /** Midnight UTC after the last simulated day. */
  end: number;
  /** Leaves out anything later than this. */
  until?: number;
};

const PERSONA_SHARES = Object.fromEntries(
  Object.entries(PERSONAS).map(([id, persona]) => [id, persona.share])
) as Record<PersonaId, number>;

export const createPerson = (random: Random, days = 1): Person => ({
  id: random.uuid(),
  persona: random.pick(PERSONA_SHARES),
  device: random.pick(DEVICE_SHARE),
  joined: random.int(0, days - 1),
  left: null,
  triedGoal: false,
  savedGoalOn: null,
  visits: 0,
  opened: new Set(),
  sawTip: false,
  random,
});

const createPeople = ({ seed, people, days }: SimulationOptions) =>
  Array.from({ length: people }, (_, index) =>
    // Everyone has their own numbers, so adding a person leaves the others unchanged.
    createPerson(createRandom(seed * 1_000_003 + index), days)
  );

/** Once a week after joining, some people stop coming. */
function mayLeave(person: Person, day: number) {
  const age = day - person.joined;
  if (age <= 0 || age % 7 !== 0) return;
  const { savedGoalOn: saved } = person;
  const keen = saved !== null && saved - person.joined < GOAL_KEEPS_PEOPLE.withinDays;
  const chance =
    PERSONAS[person.persona].leavesPerWeek * (keen ? GOAL_KEEPS_PEOPLE.leavesTimes : 1);
  if (person.random.chance(chance)) person.left = day;
}

const scrollFor = (random: Random): ScrollDepth =>
  SCROLL_DEPTHS[random.int(1, SCROLL_DEPTHS.length - 1)];

/** Everything one person does in one visit. */
export function simulateSession(
  person: Person,
  day: number,
  startsAt: number,
  errorChance: (path: PagePath, at: number) => number = () => BASELINE.error
): PlatformEvent[] {
  const { random } = person;
  const events: PlatformEvent[] = [];
  const session = random.hex(32);
  const device = random.chance(0.85) ? person.device : random.pick(DEVICE_SHARE);
  let at = startsAt;

  const add = <N extends UsageEventName>(name: N, path: PagePath, props: UsageEventProps[N]) =>
    events.push({
      id: random.uuid(),
      v: EVENT_VERSION,
      actor: person.id,
      session,
      seq: events.length,
      at: Math.round(at),
      device,
      name,
      path,
      props,
    });
  /** Notes which version they see, by the same rule as the app. */
  const see = (experiment: ExperimentId, path: PagePath) => {
    const variant = assignVariant(person.id, experiment, SIMULATED_RUN)!;
    add("experiment_seen", path, { experiment, variant, run: SIMULATED_RUN });
    return variant;
  };
  const pass = (seconds: number) => {
    at += seconds * 1000;
  };

  /** The dashboard's tip, by the same rule as the app. Returns the page it leads them to. */
  const seeTip = (path: PagePath): PagePath | null => {
    if (day - person.joined < TIP_AFTER.days || person.visits < TIP_AFTER.visits) return null;
    const tool = suggestTool({ opened: person.opened });
    if (!tool || see("tool-tip", path) === "usual" || person.sawTip) return null;
    person.sawTip = true;
    return random.chance(TIP_OPENS) ? TOOLS[tool].path : null;
  };

  let pageCount = 1 + random.count(PAGES_PER_SESSION);
  let goTo: PagePath | null = null;
  for (let index = 0; index < pageCount; index += 1) {
    const path: PagePath =
      index === 0 ? "/app" : (goTo ?? random.pick(PERSONAS[person.persona].pages));
    goTo = null;
    const page = pageInfo(path);
    const seconds = Math.min(random.around(page.seconds, 0.6), 1_500);
    const step = seconds / 6;

    add("page_view", path, {});
    person.opened.add(path);
    if (index === 0) {
      see("same-twice", path);
      goTo = seeTip(path);
      if (goTo) {
        pageCount = Math.max(pageCount, 2);
        add("feature_used", path, { feature: "tip.open" });
      }
    }
    if (index === 0 || page.loads) {
      const loads = random.around((page.loads ?? BASELINE.loads) * (device === "phone" ? 1.2 : 1));
      add("web_vital", path, { metric: "LCP", value: Math.round(loads) });
      add("web_vital", path, { metric: "TTFB", value: Math.round(loads * 0.25) });
    }
    pass(step);
    for (const widget of page.widgets ?? []) {
      if (random.chance(0.8)) add("widget_seen", path, { widget });
    }
    pass(step);
    for (const [feature, chance] of Object.entries(page.features ?? {})) {
      if (random.chance(chance)) add("feature_used", path, { feature: feature as FeatureId });
    }
    pass(step);
    if (path === "/app/budgets" && !person.triedGoal) {
      person.triedGoal = true;
      if (random.chance(GOAL_FUNNEL.opens)) {
        add("feature_used", path, { feature: "goal.new" });
        const hasIdeas = see("goal-ideas", path) === "new";
        pass(step / 2);
        if (random.chance(GOAL_FUNNEL.starts)) {
          add("form_step", path, { form: "goal", step: "started" });
          pass(random.around(30));
          const saved = random.chance(
            GOAL_FUNNEL.saves[device] + (hasIdeas ? GOAL_IDEAS_SAVE_MORE : 0)
          );
          add("form_step", path, { form: "goal", step: saved ? "submitted" : "abandoned" });
          if (saved) person.savedGoalOn = day;
        }
      }
    }
    if (random.chance(page.deadClick ?? BASELINE.deadClick)) {
      add("dead_click", path, { on: "other" });
    }
    if (random.chance(page.rageClick ?? BASELINE.rageClick)) {
      add("rage_click", path, { on: "other" });
    }
    if (random.chance(errorChance(path, at))) add("error_seen", path, { kind: "server" });
    pass(step);
    add("page_left", path, { seconds: Math.round(seconds), scroll: scrollFor(random) });
    pass(1);
  }
  person.visits += 1;
  return events;
}

const HOUR_WEIGHTS = Object.fromEntries(HOURS.map((weight, hour) => [String(hour), weight]));

/** One day at a time, in the order things happened, as a real queue would see them. */
export function* simulate(options: SimulationOptions) {
  const people = createPeople(options);
  const start = options.end - options.days * DAY;

  for (let day = 0; day < options.days; day += 1) {
    const midnight = start + day * DAY;
    const events: PlatformEvent[] = [];
    for (const person of people) {
      if (day < person.joined || person.left !== null) continue;
      mayLeave(person, day);
      if (person.left !== null) continue;

      const { random } = person;
      const perDay = PERSONAS[person.persona].sessionsPerWeek / 7;
      const visits = random.count(perDay * WEEKDAY[new Date(midnight).getUTCDay()]);
      // Everybody visits on the day they join.
      for (let visit = 0; visit < Math.max(visits, day === person.joined ? 1 : 0); visit += 1) {
        const hour = Number(random.pick(HOUR_WEIGHTS));
        events.push(...simulateSession(person, day, midnight + (hour + random.next()) * 3_600_000));
      }
    }
    const { until = Infinity } = options;
    yield {
      midnight,
      people,
      events: events.filter((event) => event.at <= until).sort((a, b) => a.at - b.at),
    };
  }
}
