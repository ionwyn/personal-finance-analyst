import { DAY_MS } from "@contract/events";
import {
  CHANCE_BANDS,
  LEARN_WEEKS,
  LIKELY,
  NOW_WEEK,
  PREDICT_DAYS,
  TEST_WEEK,
} from "@contract/predictions";
import type { QueryResults } from "@contract/queries";
import type { PlatformEvent } from "@contract/schema";
import { suggestTool, TOOL_IDS, TOOL_INPUT_DAYS, TOOLS, type ToolId } from "@contract/tools";

// ─── The predictions, checked the slow way ──────────────────────────────────
// Takes the weights the platform learned and works out everything else again: who was
// looked at, what was known about them on that day, and whether the model was right. If a
// model could see the future, or the app's formula were another, this would differ.

type Day = {
  day: number;
  visits: Set<string>;
  troubles: number;
  goals: number;
  pages: Set<string>;
  followedTip: boolean;
};

const TROUBLES = ["error_seen", "rage_click", "dead_click"];

/** What everybody did on each day, counted in days since 1970. */
function byPerson(events: PlatformEvent[], today: number) {
  const people = new Map<string, Map<number, Day>>();
  for (const event of events) {
    const day = Math.floor(event.at / DAY_MS);
    if (day >= today) continue;
    const mine = people.get(event.actor) ?? new Map<number, Day>();
    people.set(event.actor, mine);
    const own = mine.get(day) ?? {
      day,
      visits: new Set(),
      troubles: 0,
      goals: 0,
      pages: new Set(),
      followedTip: false,
    };
    mine.set(day, own);
    own.visits.add(event.session);
    if (TROUBLES.includes(event.name)) own.troubles += 1;
    if (event.props.form === "goal" && event.props.step === "submitted") own.goals += 1;
    if (event.name === "page_view") own.pages.add(event.path);
    if (event.props.feature === "tip.open") own.followedTip = true;
  }
  return [...people.values()].map((days) => [...days.values()]);
}

const sum = (list: number[]) => list.reduce((total, value) => total + value, 0);

function lookBack(days: Day[], then: number) {
  const before = days.filter((day) => day.day < then);
  if (!before.some((day) => day.day >= then - 14)) return null;
  const recent = before.filter((day) => day.day >= then - 28);
  const quiet = then - before.reduce((last, day) => Math.max(last, day.day), 0);
  const known = Math.min(then - before.reduce((first, day) => Math.min(first, day.day), then), 28);
  const pace = recent.length / Math.max(known, 7);
  return {
    quiet,
    inputs: [
      quiet / 14,
      pace,
      Math.min((quiet * pace) / 4, 1),
      known / 28,
      before.some((day) => day.goals > 0) ? 1 : 0,
      Math.min(sum(recent.map((d) => d.troubles)) / sum(recent.map((d) => d.visits.size)), 1),
    ],
    gone: !days.some((day) => day.day >= then && day.day < then + PREDICT_DAYS),
  };
}

/** How often the one who left has the higher score, of every two people where one left. */
function ranksRight(people: { gone: boolean; score: number }[]) {
  const [gone, stayed] = [true, false].map((is) => people.filter((p) => p.gone === is));
  const wins = gone.map((a) =>
    sum(stayed.map((b) => (a.score > b.score ? 1 : a.score === b.score ? 0.5 : 0)))
  );
  return sum(wins) / (gone.length * stayed.length);
}

export function leaving(events: PlatformEvent[], to: number, weights: number[]) {
  const today = Math.floor(to / DAY_MS);
  const people = byPerson(events, today);
  const lookFrom = (week: number) =>
    people.flatMap((days) => {
      const found = lookBack(days, today - PREDICT_DAYS - 7 * week);
      if (!found) return [];
      const score = sum(found.inputs.map((x, i) => x * weights[i])) + weights[weights.length - 1];
      return [{ ...found, chance: 1 / (1 + Math.exp(-score)) }];
    });

  const test = lookFrom(TEST_WEEK);
  const now = lookFrom(NOW_WEEK);
  return {
    learnedFrom: sum(LEARN_WEEKS.map((week) => lookFrom(week).length)),
    test: {
      people: test.length,
      left: test.filter((person) => person.gone).length,
      model: ranksRight(test.map(({ gone, chance }) => ({ gone, score: chance }))),
      guess: ranksRight(test.map(({ gone, quiet }) => ({ gone, score: quiet }))),
    },
    bands: CHANCE_BANDS.slice(0, -1).flatMap((from, band) => {
      const mine = test.filter((p) => p.chance >= from && p.chance < CHANCE_BANDS[band + 1]);
      if (mine.length === 0) return [];
      const expected = sum(mine.map((p) => p.chance)) / mine.length;
      return [{ band, people: mine.length, expected, left: mine.filter((p) => p.gone).length }];
    }),
    now: { people: now.length, likely: now.filter((p) => p.chance >= LIKELY).length },
  };
}

export function nextTool(
  events: PlatformEvent[],
  to: number,
  { weights, tools }: Pick<QueryResults["nextTool"], "weights" | "tools">
) {
  const today = Math.floor(to / DAY_MS);
  const people = byPerson(events, today);
  const known = tools.map((tool) => tool.id);
  const popular = [...tools].sort((a, b) => b.usually - a.usually).map((tool) => tool.id);
  const pagesOf = (days: Day[]) => new Set(days.flatMap((day) => [...day.pages]));

  const lookFrom = (week: number) => {
    const then = today - PREDICT_DAYS - 7 * week;
    return people.flatMap((days) => {
      const before = days.filter((day) => day.day < then);
      const opened = pagesOf(before);
      const recent = pagesOf(before.filter((day) => day.day >= then - TOOL_INPUT_DAYS));
      if (recent.size === 0) return [];
      const untried = known.filter((id) => !opened.has(TOOLS[id].path));
      if (untried.length === 0) return [];
      const later = pagesOf(days.filter((day) => day.day >= then && day.day < then + PREDICT_DAYS));
      // The same function that picks the tip in the app.
      const skip = TOOL_IDS.filter((id) => !known.includes(id)).map((id) => TOOLS[id].path);
      const best = suggestTool({ opened: new Set([...opened, ...skip]), recent, weights })!;
      const right = (id: ToolId) => later.has(TOOLS[id].path);
      const byPopularity = right(popular.find((id) => untried.includes(id))!);
      const followedTip = days.some((day) => day.followedTip && day.day < then + PREDICT_DAYS);
      return [{ untried, best, byModel: right(best), byPopularity, right, followedTip }];
    });
  };

  const byThemselves = (week: number) => lookFrom(week).filter((person) => !person.followedTip);
  const test = byThemselves(TEST_WEEK);
  const now = lookFrom(NOW_WEEK);
  const learn = LEARN_WEEKS.flatMap(byThemselves);
  const count = (want: (person: (typeof test)[number]) => boolean) => test.filter(want).length;
  return {
    learnedFrom: sum(learn.map((person) => person.untried.length)),
    test: {
      people: test.length,
      model: count((p) => p.byModel),
      popular: count((p) => p.byPopularity),
      onlyModel: count((p) => p.byModel && !p.byPopularity),
      onlyPopular: count((p) => p.byPopularity && !p.byModel),
    },
    tools: known.map((id) => {
      const without = learn.filter((person) => person.untried.includes(id));
      return {
        id,
        people: now.filter((person) => person.untried.includes(id)).length,
        first: now.filter((person) => person.best === id).length,
        usually: without.filter((person) => person.right(id)).length / without.length,
      };
    }),
  };
}
