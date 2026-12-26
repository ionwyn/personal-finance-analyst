import type { People, QueryName, QueryResults } from "@/lib/telemetry/contract/queries";

// ─── Hiding small groups ────────────────────────────────────────────────────
// "One person used this on a phone last week" can point at somebody, even without a
// name. Groups below this size are left out for people who only read the dashboards.

export const SMALLEST_GROUP = 5;

const small = (count: People) => count !== null && count > 0 && count < SMALLEST_GROUP;
/** Zero stays zero: nobody is in it. */
const mask = (count: People): People => (small(count) ? null : count);
/** Also hides a part whose remainder is small, since subtracting would give it away. */
const maskPart = (part: People, whole: People): People =>
  part === null || whole === null || small(part) || small(whole - part) ? null : part;
const keepLarge = <T extends { people: People }>(groups: T[]) =>
  groups.filter((group) => !small(group.people));

const RULES: { [N in QueryName]: (result: QueryResults[N]) => QueryResults[N] } = {
  overview: ({ current, previous, daily, devices }) => {
    const totals = (period: typeof current) =>
      small(period.people)
        ? { people: null, returning: null, sessions: 0, events: 0, secondsPerSession: 0 }
        : { ...period, returning: maskPart(period.returning, period.people) };
    return {
      current: totals(current),
      previous: totals(previous),
      daily: daily.map((day) =>
        small(day.people) ? { ...day, people: null, sessions: null } : day
      ),
      devices: keepLarge(devices),
    };
  },
  features: ({ people, items }) => ({
    people: mask(people),
    items: keepLarge(items).map((item) => ({
      ...item,
      repeat: maskPart(item.repeat, item.people),
      previousPeople: mask(item.previousPeople),
    })),
  }),
  friction: ({ pages, forms }) => ({ pages: keepLarge(pages), forms: keepLarge(forms) }),
  pages: keepLarge,
  journeys: ({ before, after }) => ({ before: keepLarge(before), after: keepLarge(after) }),
  retention: ({ cohorts }) => ({
    cohorts: keepLarge(cohorts).map((cohort) => ({
      ...cohort,
      weeks: cohort.weeks
        .filter((week) => !small(week.eligible))
        .map((week) => ({ ...week, returned: maskPart(week.returned, week.eligible) })),
    })),
  }),
  funnel: ({ steps, devices }) => {
    const chain = (counts: People[]) =>
      counts.map((count, i) => (i === 0 ? mask(count) : maskPart(count, counts[i - 1])));
    return {
      steps: chain(steps),
      devices: devices
        .filter((device) => !small(device.steps[0]))
        .map((device) => ({ ...device, steps: chain(device.steps) })),
    };
  },
  experiment: ({ variants, mixed }) => {
    const group = (variant: (typeof variants)["usual"]) => ({
      people: mask(variant.people),
      judged: maskPart(variant.judged, variant.people),
      reached: maskPart(variant.reached, variant.judged),
      errors: maskPart(variant.errors, variant.judged),
      slow: maskPart(variant.slow, variant.judged),
    });
    return {
      variants: { usual: group(variants.usual), new: group(variants.new) },
      mixed: mask(mixed),
    };
  },
  leaving: ({ test, bands, now, ...rest }) => ({
    ...rest,
    test: test && !small(test.people) ? { ...test, left: maskPart(test.left, test.people) } : null,
    bands: keepLarge(bands).map((band) => ({ ...band, left: maskPart(band.left, band.people) })),
    now: { people: mask(now.people), likely: maskPart(now.likely, now.people) },
  }),
  nextTool: ({ test, tools, ...rest }) => ({
    ...rest,
    test: test && {
      people: mask(test.people),
      model: maskPart(test.model, test.people),
      popular: maskPart(test.popular, test.people),
      onlyModel: mask(test.onlyModel),
      onlyPopular: mask(test.onlyPopular),
    },
    tools: keepLarge(tools).map((tool) => ({ ...tool, first: maskPart(tool.first, tool.people) })),
  }),
  live: ({ people, pages, lastHour, minutes, alerts, visits, ...rest }) => ({
    ...rest,
    people: mask(people),
    lastHour: mask(lastHour),
    // Minute by minute, this would show what one person was doing.
    minutes: small(lastHour) ? [] : minutes,
    pages: keepLarge(pages),
    alerts: keepLarge(alerts),
    visits: small(visits.people)
      ? { finished: 0, people: null, seconds: 0, pages: 0, severalTabs: 0 }
      : visits,
  }),
  pipeline: (result) => ({ ...result, people: mask(result.people) }),
};

export function hideSmallGroups<N extends QueryName>(
  name: N,
  result: QueryResults[N]
): QueryResults[N] {
  return (RULES[name] as (result: QueryResults[N]) => QueryResults[N])(result);
}
