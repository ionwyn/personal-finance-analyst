-- What happens to events while they are still arriving. Runs once per dataset:
-- submit.sh fills in {dataset} and starts this as one Flink job.
--
-- "When it happened" (happened) decides everything here, not when it got here. An event
-- can arrive late or out of order, so each question says how long it is willing to wait.

SET 'pipeline.name' = 'telemetry.{dataset}';
SET 'parallelism.default' = '1';
SET 'table.local-time-zone' = 'UTC';

-- Saves progress every 10 seconds. After a crash it carries on from there.
SET 'execution.checkpointing.interval' = '10 s';
SET 'execution.checkpointing.dir' = 'file:///data/checkpoints/{dataset}';
SET 'execution.checkpointing.externalized-checkpoint-retention' = 'RETAIN_ON_CANCELLATION';
SET 'execution.checkpointing.num-retained' = '2';

-- A quiet partition doesn't hold up the others.
SET 'table.exec.source.idle-timeout' = '30 s';
-- How long to remember ids already seen, so an event that was sent twice counts once.
SET 'table.exec.state.ttl' = '2 h';
SET 'table.exec.mini-batch.enabled' = 'true';
SET 'table.exec.mini-batch.allow-latency' = '1 s';
SET 'table.exec.mini-batch.size' = '5000';

-- ─── Events, read twice ─────────────────────────────────────────────────────
-- Alerts should be quick, so they wait 30 seconds for stragglers.
CREATE TABLE quick (
  id        STRING,
  actor     STRING,
  `session` STRING,
  device    STRING,
  name      STRING,
  path      STRING,
  props     MAP<STRING, STRING>,
  `at`      BIGINT,
  received  BIGINT,
  -- A clock that runs ahead can't push everyone else's events into the past.
  happened  AS TO_TIMESTAMP_LTZ(LEAST(`at`, received), 3),
  seen      AS PROCTIME(),
  WATERMARK FOR happened AS happened - INTERVAL '30' SECOND
) WITH (
  'connector' = 'kafka',
  'topic' = 'events.{dataset}.v1',
  'properties.bootstrap.servers' = 'redpanda:9092',
  'properties.group.id' = 'flink.quick.{dataset}',
  'scan.startup.mode' = 'group-offsets',
  'properties.auto.offset.reset' = 'earliest',
  'format' = 'json',
  'json.ignore-parse-errors' = 'true'
);

-- A visit is only over after 30 quiet minutes anyway, so it can wait 15 for stragglers.
CREATE TABLE patient (
  happened AS TO_TIMESTAMP_LTZ(LEAST(`at`, received), 3),
  seen     AS PROCTIME(),
  WATERMARK FOR happened AS happened - INTERVAL '15' MINUTE
) WITH (
  'properties.group.id' = 'flink.patient.{dataset}'
) LIKE quick (EXCLUDING GENERATED EXCLUDING WATERMARKS OVERWRITING OPTIONS);

-- Only what is happening now. Events that waited somewhere for longer, such as while the
-- platform was off, are in ClickHouse, which answers questions about the past.
CREATE VIEW quick_events AS
SELECT * FROM (
  SELECT *, ROW_NUMBER() OVER (PARTITION BY id ORDER BY seen) AS copy
  FROM quick WHERE received - `at` <= 15 * 60 * 1000
) WHERE copy = 1;

CREATE VIEW patient_events AS
SELECT * FROM (
  SELECT *, ROW_NUMBER() OVER (PARTITION BY id ORDER BY seen) AS copy
  FROM patient WHERE received - `at` <= 15 * 60 * 1000
) WHERE copy = 1;

-- ─── Visits ─────────────────────────────────────────────────────────────────
-- The browser makes a new session for every tab. Here, everything one person does with
-- less than 30 minutes in between is one visit, whichever tab or device it was on.
CREATE TABLE visits (
  actor    STRING,
  started  BIGINT,
  ended    BIGINT,
  tabs     BIGINT,
  pages    BIGINT,
  events   BIGINT,
  troubles BIGINT,
  seconds  BIGINT
) WITH (
  'connector' = 'kafka',
  'topic' = 'visits.{dataset}.v1',
  'properties.bootstrap.servers' = 'redpanda:9092',
  'key.format' = 'raw',
  'key.fields' = 'actor',
  'value.format' = 'json'
);

-- ─── Alerts ─────────────────────────────────────────────────────────────────
-- For every page and minute: the last 10 minutes, next to the hour before them.
CREATE VIEW last_10_minutes AS
SELECT path, window_end, window_time AS minute_end,
       COUNT(*) FILTER (WHERE name = 'page_view')  AS opened,
       COUNT(*) FILTER (WHERE name = 'error_seen') AS errors,
       COUNT(*) FILTER (WHERE name = 'rage_click') AS rages,
       COUNT(*) FILTER (WHERE name = 'dead_click') AS deads,
       COUNT(DISTINCT actor) FILTER (WHERE name = 'error_seen') AS error_people,
       COUNT(DISTINCT actor) FILTER (WHERE name = 'rage_click') AS rage_people,
       COUNT(DISTINCT actor) FILTER (WHERE name = 'dead_click') AS dead_people
FROM TABLE(HOP(TABLE quick_events, DESCRIPTOR(happened), INTERVAL '1' MINUTE, INTERVAL '10' MINUTE))
GROUP BY path, window_start, window_end, window_time;

CREATE VIEW last_70_minutes AS
SELECT path, window_end, window_time AS minute_end,
       COUNT(*) FILTER (WHERE name = 'page_view')  AS opened,
       COUNT(*) FILTER (WHERE name = 'error_seen') AS errors,
       COUNT(*) FILTER (WHERE name = 'rage_click') AS rages,
       COUNT(*) FILTER (WHERE name = 'dead_click') AS deads
FROM TABLE(HOP(TABLE quick_events, DESCRIPTOR(happened), INTERVAL '1' MINUTE, INTERVAL '70' MINUTE))
GROUP BY path, window_start, window_end, window_time;

CREATE VIEW compared AS
SELECT now10.path, now10.window_end, now10.opened, hour1.opened - now10.opened AS opened_before,
       kind, times, people, times_before
FROM last_10_minutes AS now10
JOIN last_70_minutes AS hour1
  ON now10.path = hour1.path AND now10.minute_end = hour1.minute_end
CROSS JOIN UNNEST(ARRAY[
  ROW('error',      now10.errors, now10.error_people, hour1.errors - now10.errors),
  ROW('rage_click', now10.rages,  now10.rage_people,  hour1.rages - now10.rages),
  ROW('dead_click', now10.deads,  now10.dead_people,  hour1.deads - now10.deads)
]) AS trouble (kind, times, people, times_before);

CREATE TABLE alerts (
  `minute` BIGINT,
  kind     STRING,
  path     STRING,
  times    BIGINT,
  people   BIGINT,
  `views`  BIGINT,
  -- How many there would have been if this were like the hour before.
  usual    DOUBLE
) WITH (
  'connector' = 'kafka',
  'topic' = 'alerts.{dataset}.v1',
  'properties.bootstrap.servers' = 'redpanda:9092',
  'format' = 'json'
);

-- ─── Who is here now ────────────────────────────────────────────────────────
-- One line per person, updated as they go. Flink forgets it after 30 quiet minutes, so
-- the next visit starts from nothing. The sink keeps the latest line in Valkey.
CREATE TABLE profiles (
  actor    STRING,
  `at`     BIGINT,
  started  BIGINT,
  path     STRING,
  device   STRING,
  pages    BIGINT,
  troubles BIGINT,
  PRIMARY KEY (actor) NOT ENFORCED
) WITH (
  'connector' = 'upsert-kafka',
  'topic' = 'profiles.{dataset}.v1',
  'properties.bootstrap.servers' = 'redpanda:9092',
  'key.format' = 'raw',
  'value.format' = 'json'
);

EXECUTE STATEMENT SET BEGIN

INSERT INTO visits
SELECT actor,
       MIN(`at`), MAX(`at`),
       COUNT(DISTINCT `session`),
       COUNT(*) FILTER (WHERE name = 'page_view'),
       COUNT(*),
       COUNT(*) FILTER (WHERE name IN ('error_seen', 'rage_click', 'dead_click')),
       COALESCE(SUM(CAST(props['seconds'] AS BIGINT)) FILTER (WHERE name = 'page_left'), 0)
FROM TABLE(SESSION(TABLE patient_events PARTITION BY actor, DESCRIPTOR(happened), INTERVAL '30' MINUTE))
GROUP BY actor, window_start, window_end;

-- The same rule as the Friction page: at least 5 times, and three times worse than before.
-- Pretending there was one more before keeps a spotless hour from making everything an alert.
INSERT INTO alerts
SELECT 1000 * CAST(TIMESTAMPDIFF(SECOND, TIMESTAMP '1970-01-01 00:00:00', window_end) AS BIGINT),
       kind, path, times, people, opened,
       CAST(times_before AS DOUBLE) / GREATEST(opened_before, 1) * opened
FROM compared
WHERE times >= 5
  AND CAST(times AS DOUBLE) / GREATEST(opened, 1) > 3.0 * (times_before + 1) / (opened_before + 1);

INSERT INTO profiles
SELECT /*+ STATE_TTL('quick_events' = '30min') */
       actor, MAX(`at`), MIN(`at`), LAST_VALUE(path), LAST_VALUE(device),
       COUNT(*) FILTER (WHERE name = 'page_view'),
       COUNT(*) FILTER (WHERE name IN ('error_seen', 'rage_click', 'dead_click'))
FROM quick_events
GROUP BY actor;

END;
