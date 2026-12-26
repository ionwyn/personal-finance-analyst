import { DAY_MS } from "@contract/events";
import {
  CHANCE_BANDS,
  ENOUGH,
  LEARN_WEEKS,
  LEAVING_INPUTS,
  LIKELY,
  NOW_WEEK,
  PREDICT_DAYS,
  TEST_WEEK,
} from "@contract/predictions";
import type { QueryResults } from "@contract/queries";
import { TOOL_IDS, TOOL_INPUT_DAYS, TOOL_INPUTS, TOOLS, type ToolId } from "@contract/tools";

import type { Rows } from "./index";

// ─── Predictions ────────────────────────────────────────────────────────────
// Logistic regression, trained by ClickHouse itself. Every person is looked at as they
// were on several past days: what they had done by then goes in, and what they did in the
// two weeks after is what the model has to guess. `week` says which day; see
// predictions.ts in the contract for why some weeks are only for testing.

/** Full passes over the same rows, since one is too few for a small app. */
const PASSES = 20;
const TRAIN = "stochasticLogisticRegression(0.03, 0.0, 64, 'Adam')";

const TODAY = "toDate(fromUnixTimestamp64Milli({to: Int64}))";
const BEFORE_TODAY = "at < fromUnixTimestamp64Milli({to: Int64})";
/** The day to look back from. */
const THEN = `${TODAY} - ${PREDICT_DAYS} - 7 * week`;
const WEEKS = `[${[...LEARN_WEEKS, TEST_WEEK, NOW_WEEK].join(", ")}]`;
const TO_LEARN_FROM = `week IN (${LEARN_WEEKS.join(", ")})`;

const inputs = (count: number) =>
  Array.from({ length: count }, (_, i) => `inputs[${i + 1}]`).join(", ");
/** The model's formula. The weights end with a constant. */
const score = (weights: string, count: number) =>
  `${weights}[${count + 1}] + arraySum((input, weight) -> input * weight, inputs, ` +
  `arraySlice(${weights}, 1, ${count}))`;

const startOfDay = (to: number) => Math.floor(to / DAY_MS) * DAY_MS;
const number = (value: unknown) => Number(value ?? 0);

// ─── Who may stop coming ────────────────────────────────────────────────────

const LEAVING_COUNT = Object.keys(LEAVING_INPUTS).length;

/** Everyone who came in the two weeks before that day. `gone` is whether they came after it. */
const LEAVING = `
  days AS (
    SELECT actor, toDate(at) AS day, uniqExact(session) AS visits,
           countIf(name IN ('error_seen', 'rage_click', 'dead_click')) AS troubles,
           countIf(name = 'form_step' AND target = 'goal' AND detail = 'submitted') AS goals
    FROM events FINAL WHERE ${BEFORE_TODAY} GROUP BY actor, day),
  people AS (
    SELECT actor, week, ${THEN} AS then,
           dateDiff('day', maxIf(day, day < then), then) AS quiet,
           least(dateDiff('day', minIf(day, day < then), then), 28) AS known,
           countIf(day < then AND day >= then - 28) / greatest(known, 7) AS pace,
           sumIf(visits, day < then AND day >= then - 28) AS recent_visits,
           [quiet / 14,
            pace,
            least(quiet * pace / 4, 1),
            known / 28,
            toFloat64(sumIf(goals, day < then) > 0),
            least(sumIf(troubles, day < then AND day >= then - 28) / recent_visits, 1)] AS inputs,
           countIf(day >= then AND day < then + ${PREDICT_DAYS}) = 0 AS gone
    FROM days ARRAY JOIN ${WEEKS} AS week
    GROUP BY actor, week
    HAVING countIf(day < then AND day >= then - 14) > 0)`;

export async function leaving(
  rows: Rows,
  params: { to: number }
): Promise<QueryResults["leaving"]> {
  const to = startOfDay(params.to);
  const [learned] = await rows<{ people: string; left: string; weights: number[] }>(
    `WITH ${LEAVING}
     SELECT count() AS people, countIf(gone) AS left,
            ${TRAIN}(if(gone, 1, -1), ${inputs(LEAVING_COUNT)}) AS weights
     FROM (SELECT * FROM people ARRAY JOIN range(${PASSES}) AS pass
           WHERE ${TO_LEARN_FROM} ORDER BY pass, cityHash64(actor, week, pass))`,
    { to }
  );
  const learnedFrom = number(learned?.people) / PASSES;
  const left = number(learned?.left) / PASSES;
  const enough =
    learnedFrom >= ENOUGH.learn && Math.min(left, learnedFrom - left) >= ENOUGH.positives;

  // The active people can be counted without a model.
  const weights = enough ? learned.weights : Array<number>(LEAVING_COUNT + 1).fill(0);
  const scored = `WITH ${LEAVING},
    scored AS (SELECT *, 1 / (1 + exp(-(${score("{weights: Array(Float64)}", LEAVING_COUNT)})))
                 AS chance FROM people)`;
  const [tested, bands, now] = await Promise.all([
    rows<Record<"people" | "left", string> & Record<"model" | "guess", number | null>>(
      `${scored}
       SELECT count() AS people, countIf(gone) AS left,
              arrayROCAUC(groupArray(chance), groupArray(gone)) AS model,
              arrayROCAUC(groupArray(quiet), groupArray(gone)) AS guess
       FROM scored WHERE week = ${TEST_WEEK}`,
      { to, weights }
    ),
    rows<{ band: number; people: string; expected: number; left: string }>(
      `${scored}
       SELECT arrayLastIndex(edge -> chance >= edge, [${CHANCE_BANDS.slice(0, -1).join(", ")}]) - 1
                AS band,
              count() AS people, avg(chance) AS expected, countIf(gone) AS left
       FROM scored WHERE week = ${TEST_WEEK} GROUP BY band ORDER BY band`,
      { to, weights }
    ),
    rows<Record<"people" | "likely", string>>(
      `${scored}
       SELECT count() AS people, countIf(chance >= ${LIKELY}) AS likely
       FROM scored WHERE week = ${NOW_WEEK}`,
      { to, weights }
    ),
  ]);
  const [test] = tested;
  const [here] = now;
  const testable = enough && number(test.people) >= ENOUGH.test && test.model !== null;
  return {
    learnedFrom,
    weights: enough ? weights : null,
    test: testable
      ? {
          people: number(test.people),
          left: number(test.left),
          model: number(test.model),
          guess: number(test.guess),
        }
      : null,
    bands: testable
      ? bands.map((row) => ({
          band: number(row.band),
          people: number(row.people),
          expected: row.expected,
          left: number(row.left),
        }))
      : [],
    now: { people: number(here.people), likely: enough ? number(here.likely) : 0 },
  };
}

// ─── Which tool someone would start to use next ─────────────────────────────

/**
 * One row for everyone and each tool they hadn't opened by that day. `followed_tip` says
 * whether they had followed a tip by the end of the two weeks: without leaving those out,
 * the model would learn from its own advice, and then give more of it.
 */
const UNTRIED = `
  opens AS (
    SELECT actor, if(name = 'page_view', path, '') AS path, toDate(at) AS day
    FROM events
    WHERE (name = 'page_view' OR (name = 'feature_used' AND target = 'tip.open'))
      AND ${BEFORE_TODAY}
    GROUP BY actor, path, day),
  people AS (
    SELECT actor, week, ${THEN} AS then,
           groupUniqArrayIf(path, day < then) AS opened,
           groupUniqArrayIf(path, day < then AND day >= then - ${TOOL_INPUT_DAYS}) AS recent,
           groupUniqArrayIf(path, day >= then AND day < then + ${PREDICT_DAYS}) AS later,
           countIf(path = '' AND day < then + ${PREDICT_DAYS}) > 0 AS followed_tip,
           arrayMap(page -> toFloat64(has(recent, page)), {pages: Array(String)}) AS inputs
    FROM opens ARRAY JOIN ${WEEKS} AS week
    GROUP BY actor, week HAVING notEmpty(recent)),
  untried AS (
    SELECT actor, week, inputs, followed_tip, tool, has(later, tool) AS started
    FROM people ARRAY JOIN {tools: Array(String)} AS tool
    WHERE NOT has(opened, tool))`;

export async function nextTool(
  rows: Rows,
  params: { to: number }
): Promise<QueryResults["nextTool"]> {
  const to = startOfDay(params.to);
  const count = TOOL_INPUTS.length;
  const learned = await rows<{ tool: string; people: string; began: string; weights: number[] }>(
    `WITH ${UNTRIED}
     SELECT tool, count() AS people, countIf(started) AS began,
            ${TRAIN}(if(started, 1, -1), ${inputs(count)}) AS weights
     FROM (SELECT * FROM untried ARRAY JOIN range(${PASSES}) AS pass
           WHERE ${TO_LEARN_FROM} AND NOT followed_tip
           ORDER BY pass, cityHash64(actor, week, tool, pass))
     GROUP BY tool`,
    { to, pages: TOOL_INPUTS, tools: TOOL_IDS.map((id) => TOOLS[id].path) }
  );
  const known = TOOL_IDS.flatMap((id) => {
    const row = learned.find((item) => item.tool === TOOLS[id].path);
    const people = number(row?.people) / PASSES;
    const started = number(row?.began) / PASSES;
    return row && people >= ENOUGH.learn && started >= ENOUGH.positives
      ? [{ id, people, usually: started / people, weights: row.weights }]
      : [];
  });
  const learnedFrom = known.reduce((sum, tool) => sum + tool.people, 0);
  if (known.length === 0) return { learnedFrom, weights: {}, test: null, tools: [] };

  const values = {
    to,
    pages: TOOL_INPUTS,
    tools: known.map((tool) => TOOLS[tool.id].path),
    weights: known.map((tool) => tool.weights),
    usually: known.map((tool) => tool.usually),
  };
  const scored = `WITH ${UNTRIED},
    scored AS (SELECT *, indexOf({tools: Array(String)}, tool) AS nr,
                      {weights: Array(Array(Float64))}[nr] AS own,
                      ${score("own", count)} AS score,
                      {usually: Array(Float64)}[nr] AS usually
               FROM untried)`;
  const [[test], now] = await Promise.all([
    rows<Record<"people" | "model" | "popular" | "only_model" | "only_popular", string>>(
      `${scored}
       SELECT count() AS people, countIf(by_model) AS model, countIf(by_popularity) AS popular,
              countIf(by_model AND NOT by_popularity) AS only_model,
              countIf(by_popularity AND NOT by_model) AS only_popular
       FROM (SELECT argMax(started, score) AS by_model, argMax(started, usually) AS by_popularity
             FROM scored WHERE week = ${TEST_WEEK} AND NOT followed_tip GROUP BY actor)`,
      values
    ),
    rows<{ tool: string; people: string; first: string }>(
      `${scored}
       SELECT tool, count() AS people, countIf(tool = best) AS first
       FROM (SELECT groupArray(tool) AS untried_tools, argMax(tool, score) AS best
             FROM scored WHERE week = ${NOW_WEEK} GROUP BY actor)
       ARRAY JOIN untried_tools AS tool
       GROUP BY tool`,
      values
    ),
  ]);
  return {
    learnedFrom,
    weights: Object.fromEntries(known.map((tool) => [tool.id, tool.weights])),
    test:
      number(test.people) >= ENOUGH.test
        ? {
            people: number(test.people),
            model: number(test.model),
            popular: number(test.popular),
            onlyModel: number(test.only_model),
            onlyPopular: number(test.only_popular),
          }
        : null,
    tools: known.map(({ id, usually }: { id: ToolId; usually: number }) => {
      const row = now.find((item) => item.tool === TOOLS[id].path);
      return { id, people: number(row?.people), first: number(row?.first), usually };
    }),
  };
}
