import type { ExperimentResult } from "@/lib/behaviour/experiments";
import { SLOW_MS, standsOut } from "@/lib/behaviour/friction";
import { writeSteps } from "@/lib/behaviour/funnels";
import { formLabel } from "@/lib/behaviour/labels";
import { difference } from "@/lib/experiments/stats";
import { judge, type Verdict } from "@/lib/experiments/verdict";
import { type ExperimentId, experimentInfo } from "@/lib/telemetry/contract/experiments";
import type { People, QueryResults } from "@/lib/telemetry/contract/queries";

// ─── What to fix next ───────────────────────────────────────────────────────
// Pure. Reads the other dashboards and keeps what is worth acting on, in order of how
// many people it touches. Every rule is strict, because a list that is often wrong soon
// goes unread.

export type Suggestion = {
  key: string;
  title: string;
  why: string;
  /** About how many people in the period it concerns. Null when that says little. */
  people: number | null;
  /** The dashboard with the numbers, relative to /admin/behaviour. */
  path: string;
  /** Extra filters for that dashboard. */
  query?: Record<string, string>;
};

export type Evidence = {
  friction: QueryResults["friction"];
  /** For each form: who began it, and who of them saved it. */
  forms: { form: string; funnel: QueryResults["funnel"] }[];
  experiments: ExperimentResult[];
};

/** Fewer than this say little about a page or a form. */
const ENOUGH_VIEWS = 20;
const ENOUGH_PEOPLE = 20;
/**
 * Many forms are compared at once, so each needs stronger evidence than one would on its
 * own: this happens by chance about once in 700 times.
 */
const Z_FORMS = 3;
/** A gap smaller than this isn't worth a redesign. */
const WORTHWHILE_GAP = 0.1;
/** Fewer saved than this, and the form itself is worth a look. */
const FEW_SAVE = 0.4;
/** Changes nothing, so any winner is luck. Only an uneven split means something. */
const CHANGES_NOTHING: ExperimentId = "same-twice";

const percent = (share: number) => `${Math.round(share * 100)}%`;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

export const formSteps = (form: string) => [`form:${form}.started`, `form:${form}.submitted`];

/** People who met something at least once, if it happens in this share of a page's views. */
function touched({ people, views }: { people: People; views: number }, perView: number) {
  if (people === null || people === 0) return null;
  return Math.round(people * (1 - (1 - Math.min(1, perView)) ** (views / people)));
}

function onPages({ pages }: Evidence["friction"]): Suggestion[] {
  return pages
    .filter((page) => page.views >= ENOUGH_VIEWS)
    .flatMap((page) => {
      const found: Suggestion[] = [];
      const add = (key: string, title: string, why: string, perView: number) =>
        found.push({
          key: `${key}:${page.path}`,
          title,
          why,
          people: touched(page, perView),
          path: "/friction",
        });

      if (page.lcp !== null && page.lcp > SLOW_MS) {
        add(
          "slow",
          `Make ${page.path} load faster`,
          `In a quarter of visits, its main content takes ${seconds(page.lcp)} or longer. Over ${seconds(SLOW_MS)} feels slow.`,
          0.25
        );
      }
      if (standsOut(page, pages, "errors")) {
        const share = page.errors / page.views;
        add(
          "errors",
          `Fix the errors on ${page.path}`,
          `There are ${(share * 100).toFixed(1)} for every 100 times it’s opened, at least three times as many as elsewhere.`,
          share
        );
      }
      if (standsOut(page, pages, "deadClicks") || standsOut(page, pages, "rageClicks")) {
        const share = Math.max(page.deadClicks, page.rageClicks) / page.views;
        add(
          "clicks",
          `Find out what people try to click on ${page.path}`,
          `For every 100 times it’s opened, there are ${((page.deadClicks / page.views) * 100).toFixed(1)} clicks on nothing and ${((page.rageClicks / page.views) * 100).toFixed(1)} bursts of repeated clicks. Something there probably looks like a button and isn’t, or responds too late.`,
          share
        );
      }
      return found;
    });
}

function onForms(forms: Evidence["forms"]): Suggestion[] {
  return forms.flatMap(({ form, funnel }): Suggestion[] => {
    const about = {
      path: "/funnels",
      query: { steps: writeSteps(formSteps(form)) },
    };
    const name = formLabel(form).toLowerCase();
    const on = (device: string) => {
      const [of, reached] = funnel.devices.find((row) => row.device === device)?.steps ?? [];
      return of && reached !== null && reached !== undefined ? { of, reached } : null;
    };
    const [phone, desktop] = [on("phone"), on("desktop")];
    if (phone && desktop && Math.min(phone.of, desktop.of) >= ENOUGH_PEOPLE) {
      const gap = difference(phone, desktop, Z_FORMS);
      if (gap && gap.low > 0 && gap.by >= WORTHWHILE_GAP) {
        return [
          {
            key: `phone:${form}`,
            title: `Make the ${name} form easier on a phone`,
            why: `${percent(phone.reached / phone.of)} of those who begin it on a phone save it, against ${percent(desktop.reached / desktop.of)} on a computer.`,
            people: Math.round(phone.of * gap.by),
            ...about,
          },
        ];
      }
    }

    const [started, saved] = funnel.steps;
    if (!started || saved === null || started < ENOUGH_PEOPLE) return [];
    if (saved / started >= FEW_SAVE) return [];
    return [
      {
        key: `form:${form}`,
        title: `Shorten or explain the ${name} form`,
        why: `Only ${percent(saved / started)} of those who begin it save it, on any device.`,
        people: started - saved,
        ...about,
      },
    ];
  });
}

const DECISIONS: Partial<Record<Verdict, { title: (name: string) => string; why: string }>> = {
  better: {
    title: (name) => `Give everyone the new version of “${name}”`,
    why: "Enough people have seen it, and it does better than the usual one.",
  },
  worse: {
    title: (name) => `Stop “${name}”`,
    why: "Enough people have seen the new version, and it does worse than the usual one.",
  },
  harmful: {
    title: (name) => `Check “${name}” for errors and slow pages`,
    why: "More people with the new version ran into one. Luck alone does that about once in 40 times, so look before you stop it.",
  },
  uneven: {
    title: (name) => `Check how “${name}” picks people`,
    why: "Its two groups differ more in size than chance allows, so its result can’t be trusted.",
  },
  same: {
    title: (name) => `End “${name}”`,
    why: "Enough people have seen it, and it makes no clear difference.",
  },
};

function onExperiments(experiments: ExperimentResult[]): Suggestion[] {
  return experiments.flatMap(({ id, state, data }): Suggestion[] => {
    // One that has ended needs no decision any more.
    if (!data || (state && state.status !== "RUNNING")) return [];
    const info = experimentInfo(id);
    const { verdict, goal, errors, slow } = judge(info, data.variants);
    const decision = DECISIONS[verdict];
    if (!decision || (id === CHANGES_NOTHING && verdict !== "uneven")) return [];

    const { usual, new: next } = data.variants;
    const isAboutGoal = verdict === "better" || verdict === "worse";
    const gap = isAboutGoal
      ? Math.abs(goal?.by ?? 0)
      : verdict === "harmful"
        ? Math.max(errors?.by ?? 0, slow?.by ?? 0)
        : 0;
    const numbers = isAboutGoal
      ? ` “${info.goal}” went from ${share(usual)} to ${share(next)} of people.`
      : "";
    return [
      {
        key: `experiment:${id}:${verdict}`,
        title: decision.title(info.name),
        why: decision.why + numbers,
        people: gap > 0 ? Math.round(((usual.people ?? 0) + (next.people ?? 0)) * gap) : null,
        path: "/experiments",
      },
    ];
  });
}

const share = ({ reached, judged }: { reached: People; judged: People }) =>
  reached === null || !judged ? "–" : percent(reached / judged);

export function findSuggestions({ friction, forms, experiments }: Evidence): Suggestion[] {
  return [...onPages(friction), ...onForms(forms), ...onExperiments(experiments)].sort(
    (a, b) => (b.people ?? -1) - (a.people ?? -1) || a.key.localeCompare(b.key)
  );
}
