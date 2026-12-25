import type { ClickHouseClient } from "@clickhouse/client";
import { DAY_MS, type Device } from "@contract/events";
import {
  type Alert,
  type Dataset,
  periodStart,
  QUERY_PARAMS,
  type QueryName,
  type QueryParams,
  type QueryResults,
} from "@contract/queries";

import { databaseOf } from "../platform";
import { fillDays, fillMinutes, groupAlerts, reachedSteps, retentionTable } from "./shape";

// ─── Answers for the dashboards ─────────────────────────────────────────────
// Values always travel as ClickHouse parameters, never inside the SQL. FINAL counts an
// event once even when it was stored twice.

type Rows = <T>(sql: string, params?: Record<string, unknown>) => Promise<T[]>;

/** ClickHouse sends large whole numbers as text, to keep them exact. */
const number = (value: unknown) => Number(value ?? 0);

const FROM = "fromUnixTimestamp64Milli({from: Int64})";
const TO = "fromUnixTimestamp64Milli({to: Int64})";
const IN_PERIOD = `at >= ${FROM} AND at < ${TO}`;

type Answer<N extends QueryName> = (
  rows: Rows,
  /** With defaults filled in and checked. */
  params: QueryParams<N>
) => Promise<QueryResults[N]>;

const overview: Answer<"overview"> = async (rows, { days, to }) => {
  const from = periodStart({ days, to });
  const range = { from, to, before: from - days * DAY_MS };
  type Totals = Record<"now" | "people" | "sessions" | "events" | "returning", string>;

  const [totals, times, daily, devices] = await Promise.all([
    rows<Totals>(
      `WITH firsts AS (SELECT actor, min(at) AS first FROM events FINAL GROUP BY actor)
       SELECT at >= ${FROM} AS now, uniqExact(actor) AS people, uniqExact(session) AS sessions,
              count() AS events,
              uniqExactIf(actor, first < if(now, ${FROM}, fromUnixTimestamp64Milli({before: Int64})))
                AS returning
       FROM events FINAL INNER JOIN firsts USING (actor)
       WHERE at >= fromUnixTimestamp64Milli({before: Int64}) AND at < ${TO}
       GROUP BY now`,
      range
    ),
    rows<{ now: number; seconds: number }>(
      `SELECT now, quantileExact(0.5)(seconds) AS seconds
       FROM (SELECT session, min(at) >= ${FROM} AS now, sumIf(value, name = 'page_left') AS seconds
             FROM events FINAL
             WHERE at >= fromUnixTimestamp64Milli({before: Int64}) AND at < ${TO}
             GROUP BY session)
       GROUP BY now`,
      range
    ),
    rows<{ day: string; people: string; sessions: string }>(
      `SELECT toDate(at) AS day, uniqExact(actor) AS people, uniqExact(session) AS sessions
       FROM events FINAL WHERE ${IN_PERIOD} GROUP BY day ORDER BY day`,
      range
    ),
    rows<{ device: Device; people: string; sessions: string }>(
      `SELECT device, uniqExact(actor) AS people, uniqExact(session) AS sessions
       FROM events FINAL WHERE ${IN_PERIOD} GROUP BY device ORDER BY people DESC, device`,
      range
    ),
  ]);

  const period = (now: 0 | 1) => {
    const row = totals.find((total) => Number(total.now) === now);
    const time = times.find((item) => Number(item.now) === now);
    return {
      people: number(row?.people),
      sessions: number(row?.sessions),
      events: number(row?.events),
      returning: number(row?.returning),
      secondsPerSession: number(time?.seconds),
    };
  };
  const counts = (row: { people: string; sessions: string }) => ({
    people: number(row.people),
    sessions: number(row.sessions),
  });
  return {
    current: period(1),
    previous: period(0),
    daily: fillDays(
      daily.map((row) => ({ day: row.day, ...counts(row) })),
      range,
      { people: 0, sessions: 0 }
    ),
    devices: devices.map((row) => ({ device: row.device, ...counts(row) })),
  };
};

/** Things people do that have their own event, counted next to the labelled buttons. */
const FEATURE = `multiIf(
  name = 'feature_used', target,
  name = 'assistant_asked', 'assistant.ask',
  name = 'palette_opened', 'palette.open',
  name = 'plan_changed', concat('plan.', target),
  name = 'insight_opened', 'insight.open',
  name = 'export_downloaded', 'data.export',
  name = 'widget_seen', target,
  '')`;

const features: Answer<"features"> = async (rows, { days, to }) => {
  const from = periodStart({ days, to });
  const range = { from, to, before: from - days * DAY_MS };
  const [everyone, items] = await Promise.all([
    rows<{ people: string }>(
      `SELECT uniqExact(actor) AS people FROM events FINAL WHERE ${IN_PERIOD}`,
      range
    ),
    rows<Record<"kind" | "item" | "people" | "uses" | "repeat" | "previousPeople", string>>(
      `SELECT kind, item, countIf(times > 0) AS people, sum(times) AS uses,
              countIf(used_days >= 2) AS repeat, countIf(earlier > 0) AS previousPeople
       FROM (SELECT if(name = 'widget_seen', 'widget', 'feature') AS kind, ${FEATURE} AS item, actor,
                    countIf(at >= ${FROM}) AS times, countIf(at < ${FROM}) AS earlier,
                    uniqExactIf(toDate(at), at >= ${FROM}) AS used_days
             FROM events FINAL
             WHERE at >= fromUnixTimestamp64Milli({before: Int64}) AND at < ${TO} AND item != ''
             GROUP BY kind, item, actor)
       GROUP BY kind, item ORDER BY people DESC, item`,
      range
    ),
  ]);
  return {
    people: number(everyone[0]?.people),
    items: items.map((row) => ({
      kind: row.kind === "widget" ? "widget" : "feature",
      id: row.item,
      people: number(row.people),
      uses: number(row.uses),
      repeat: number(row.repeat),
      previousPeople: number(row.previousPeople),
    })),
  };
};

const friction: Answer<"friction"> = async (rows, params) => {
  const range = { from: periodStart(params), to: params.to };
  const [pages, forms] = await Promise.all([
    rows<
      Record<"path" | "people" | "views" | "rage" | "dead" | "errors" | "readings", string> & {
        lcp: number;
      }
    >(
      `SELECT path, uniqExact(actor) AS people, countIf(name = 'page_view') AS views,
              countIf(name = 'rage_click') AS rage, countIf(name = 'dead_click') AS dead,
              countIf(name = 'error_seen') AS errors,
              countIf(name = 'web_vital' AND target = 'LCP') AS readings,
              quantileExactIf(0.75)(value, name = 'web_vital' AND target = 'LCP') AS lcp
       FROM events FINAL WHERE ${IN_PERIOD}
       GROUP BY path HAVING views > 0 ORDER BY views DESC LIMIT 100`,
      range
    ),
    rows<Record<"form" | "people" | "started" | "submitted", string>>(
      `SELECT target AS form, uniqExact(actor) AS people, countIf(detail = 'started') AS started,
              countIf(detail = 'submitted') AS submitted
       FROM events FINAL WHERE ${IN_PERIOD} AND name = 'form_step'
       GROUP BY form ORDER BY started DESC`,
      range
    ),
  ]);
  return {
    pages: pages.map((page) => ({
      path: page.path,
      people: number(page.people),
      views: number(page.views),
      rageClicks: number(page.rage),
      deadClicks: number(page.dead),
      errors: number(page.errors),
      lcp: number(page.readings) > 0 ? number(page.lcp) : null,
    })),
    forms: forms.map((form) => ({
      form: form.form,
      people: number(form.people),
      started: number(form.started),
      submitted: number(form.submitted),
    })),
  };
};

const pages: Answer<"pages"> = async (rows, params) => {
  const found = await rows<{ path: string; people: string; views: string }>(
    `SELECT path, uniqExact(actor) AS people, count() AS views
     FROM events FINAL WHERE ${IN_PERIOD} AND name = 'page_view'
     GROUP BY path ORDER BY views DESC, path LIMIT 100`,
    { from: periodStart(params), to: params.to }
  );
  return found.map((page) => ({
    path: page.path,
    people: number(page.people),
    views: number(page.views),
  }));
};

const journeys: Answer<"journeys"> = async (rows, params) => {
  const found = await rows<{ side: string; page: string; people: string; visits: string }>(
    `SELECT tupleElement(neighbour, 1) AS side, tupleElement(neighbour, 2) AS page,
            uniqExact(actor) AS people, count() AS visits
     FROM (SELECT actor, path,
                  lagInFrame(toString(path), 1, '') OVER visit AS previous,
                  leadInFrame(toString(path), 1, '') OVER visit AS next
           FROM events FINAL WHERE ${IN_PERIOD} AND name = 'page_view'
           WINDOW visit AS (PARTITION BY session ORDER BY seq
                            ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING))
     ARRAY JOIN [('before', previous), ('after', next)] AS neighbour
     WHERE path = {path: String}
     GROUP BY side, page ORDER BY visits DESC, page`,
    { from: periodStart(params), to: params.to, path: params.path }
  );
  const side = (name: string) =>
    found
      .filter((row) => row.side === name)
      .map((row) => ({
        path: row.page,
        people: number(row.people),
        visits: number(row.visits),
      }));
  return { before: side("before"), after: side("after") };
};

const retention: Answer<"retention"> = async (rows, params) => {
  const range = { from: periodStart(params), to: params.to };
  const firsts = `SELECT actor, toDate(min(at)) AS first FROM events FINAL GROUP BY actor
                  HAVING first >= toDate(${FROM})`;
  const [joined, returned] = await Promise.all([
    rows<{ first: string; people: string }>(
      `SELECT first, count() AS people FROM (${firsts}) GROUP BY first ORDER BY first`,
      range
    ),
    // A week counts for someone only once it is over, or the latest ones look bad.
    rows<{ cohort: string; week: string; people: string }>(
      `SELECT toMonday(first) AS cohort, intDiv(dateDiff('day', first, toDate(at)), 7) AS week,
              uniqExact(actor) AS people
       FROM events FINAL INNER JOIN (${firsts}) AS joined USING (actor)
       WHERE at < ${TO} AND first + 7 * (week + 1) <= toDate(${TO})
       GROUP BY cohort, week`,
      range
    ),
  ]);
  return {
    cohorts: retentionTable(
      joined.map((row) => ({ first: row.first, people: number(row.people) })),
      returned.map((row) => ({
        cohort: row.cohort,
        week: number(row.week),
        people: number(row.people),
      })),
      params.to
    ),
  };
};

const funnel: Answer<"funnel"> = async (rows, params) => {
  const { steps, withinHours } = params;
  const conditions = steps.map((_, i) =>
    [
      `name = {name${i}: String}`,
      ...["target", "detail", "path"].map(
        (field) => `({${field}${i}: String} = '' OR ${field} = {${field}${i}: String})`
      ),
    ].join(" AND ")
  );
  const values = Object.fromEntries(
    steps.flatMap(({ name, target = "", detail = "", path = "" }, i) => [
      [`name${i}`, name],
      [`target${i}`, target],
      [`detail${i}`, detail],
      [`path${i}`, path],
    ])
  );
  const found = await rows<{ device: Device; reached: number; people: string }>(
    `SELECT started_on AS device, reached, count() AS people
     FROM (SELECT actor, argMinIf(device, at, ${conditions[0]}) AS started_on,
                  windowFunnel({window: UInt64})(toUInt64(toUnixTimestamp64Milli(at)),
                    ${conditions.join(", ")}) AS reached
           FROM events FINAL WHERE ${IN_PERIOD} GROUP BY actor)
     WHERE reached > 0 GROUP BY started_on, reached`,
    {
      ...values,
      from: periodStart(params),
      to: params.to,
      window: withinHours * 60 * 60 * 1000,
    }
  );
  return reachedSteps(
    found.map((row) => ({ ...row, reached: Number(row.reached), people: number(row.people) })),
    steps.length
  );
};

type StoredAnswers = Omit<
  QueryResults["pipeline"],
  "waiting" | "deadLetters" | "bytes" | "processing"
>;

/** The part of `pipeline` that comes from the events table. */
export async function pipeline(rows: Rows, to: number): Promise<StoredAnswers> {
  const [totals, hourly, names] = await Promise.all([
    rows<Record<"events" | "people" | "lastEventAt" | "lastReceivedAt", string>>(
      `SELECT count() AS events, uniqExact(actor) AS people,
              toUnixTimestamp64Milli(max(at)) AS lastEventAt,
              toUnixTimestamp64Milli(max(received)) AS lastReceivedAt
       FROM events FINAL`
    ),
    rows<{ hour: string; events: string; p50: number; p95: number }>(
      `SELECT toUnixTimestamp(toStartOfHour(received)) AS hour, count() AS events,
              quantile(0.5)(greatest(dateDiff('millisecond', at, received), 0)) / 1000 AS p50,
              quantile(0.95)(greatest(dateDiff('millisecond', at, received), 0)) / 1000 AS p95
       FROM events FINAL WHERE received >= fromUnixTimestamp64Milli({from: Int64})
       GROUP BY hour ORDER BY hour`,
      { from: to - 2 * DAY_MS }
    ),
    rows<{ name: StoredAnswers["names"][number]["name"]; events: string }>(
      `SELECT name, count() AS events FROM events FINAL
       WHERE received >= fromUnixTimestamp64Milli({from: Int64})
       GROUP BY name ORDER BY events DESC, name`,
      { from: to - 2 * DAY_MS }
    ),
  ]);
  const events = number(totals[0]?.events);
  return {
    events,
    people: number(totals[0]?.people),
    lastEventAt: events > 0 ? number(totals[0].lastEventAt) : null,
    lastReceivedAt: events > 0 ? number(totals[0].lastReceivedAt) : null,
    hourly: hourly.map((row) => ({
      hour: number(row.hour) * 1000,
      events: number(row.events),
      delayP50: number(row.p50),
      delayP95: number(row.p95),
    })),
    names: names.map((row) => ({ name: row.name, events: number(row.events) })),
  };
}

type StoredLive = Pick<QueryResults["live"], "lastHour" | "minutes" | "alerts" | "visits">;

/** The part of `live` that comes from the tables. */
export async function live(rows: Rows, to: number): Promise<StoredLive> {
  const range = { hour: to - 60 * 60 * 1000, day: to - DAY_MS };
  const [hour, minutes, alerts, visits] = await Promise.all([
    rows<{ people: string }>(
      `SELECT uniqExact(actor) AS people
       FROM events WHERE at >= fromUnixTimestamp64Milli({hour: Int64})`,
      range
    ),
    rows<{ minute: number; events: string }>(
      `SELECT toUnixTimestamp(toStartOfMinute(at)) AS minute, count() AS events
       FROM events FINAL WHERE at >= fromUnixTimestamp64Milli({hour: Int64})
       GROUP BY minute`,
      range
    ),
    rows<Record<"happened" | "times" | "people" | "usual", number> & Pick<Alert, "kind" | "path">>(
      `SELECT toUnixTimestamp(minute) AS happened, kind, path, times, people, usual
       FROM alerts FINAL WHERE minute >= fromUnixTimestamp64Milli({day: Int64})`,
      range
    ),
    rows<Record<"finished" | "people" | "typical_seconds" | "typical_pages" | "several", string>>(
      `SELECT count() AS finished, uniqExact(actor) AS people,
              quantileExact(0.5)(seconds) AS typical_seconds,
              quantileExact(0.5)(pages) AS typical_pages, countIf(tabs > 1) AS several
       FROM visits FINAL WHERE ended >= fromUnixTimestamp64Milli({day: Int64})`,
      range
    ),
  ]);
  return {
    lastHour: number(hour[0]?.people),
    minutes: fillMinutes(
      minutes.map((row) => ({ minute: number(row.minute) * 1000, events: number(row.events) })),
      to
    ),
    alerts: groupAlerts(
      alerts.map(({ happened, kind, path, ...row }) => ({
        kind,
        path,
        minute: number(happened) * 1000,
        times: number(row.times),
        people: number(row.people),
        usual: number(row.usual),
      }))
    ),
    visits: {
      finished: number(visits[0]?.finished),
      people: number(visits[0]?.people),
      seconds: number(visits[0]?.typical_seconds),
      pages: number(visits[0]?.typical_pages),
      severalTabs: number(visits[0]?.several),
    },
  };
}

const ANSWERS: { [N in Exclude<QueryName, "pipeline" | "live">]: Answer<N> } = {
  overview,
  features,
  friction,
  pages,
  journeys,
  retention,
  funnel,
};
export type StoredQuery = keyof typeof ANSWERS;

export const rowsFrom =
  (store: ClickHouseClient, dataset: Dataset): Rows =>
  async <T>(sql: string, params?: Record<string, unknown>) => {
    const result = await store.query({
      query: sql.replace(/\b(FROM|JOIN) (events|visits|alerts)\b/g, `$1 ${databaseOf(dataset)}.$2`),
      query_params: params,
      format: "JSONEachRow",
    });
    return result.json<T>();
  };

/** Throws a ZodError when the values don't fit the question. */
export async function answer<N extends StoredQuery>(
  store: ClickHouseClient,
  dataset: Dataset,
  name: N,
  params: unknown
): Promise<QueryResults[N]> {
  const checked = QUERY_PARAMS[name].parse(params) as QueryParams<N>;
  return (ANSWERS[name] as Answer<N>)(rowsFrom(store, dataset), checked);
}
