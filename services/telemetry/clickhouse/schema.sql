-- Runs once per dataset: bi_live holds real people, bi_sim holds the simulator's.
-- {database} is filled in by src/store.ts. Statements end with a semicolon at the end of a line. Safe to run again.

-- One row per event. Sending an event twice leaves two rows until ClickHouse merges
-- them, so questions read it with FINAL, which counts each id once.
CREATE TABLE IF NOT EXISTS {database}.events
(
    id       UUID,
    v        UInt8,
    actor    UUID,
    session  FixedString(32),
    seq      UInt32,
    at       DateTime64(3, 'UTC'),
    received DateTime64(3, 'UTC'),
    device   LowCardinality(String),
    name     LowCardinality(String),
    path     LowCardinality(String),
    -- What the event was about: a feature, panel, form, measurement or kind.
    target   LowCardinality(String),
    -- The step, rating or model, where there is one.
    detail   LowCardinality(String),
    -- Seconds or a measurement, where there is one.
    value    Float64,
    scroll   UInt8
)
ENGINE = ReplacingMergeTree(received)
PARTITION BY toYYYYMM(at)
ORDER BY (actor, at, id)
TTL toDateTime(at) + INTERVAL 180 DAY;

-- Totals that outlive the events. Nothing here leads back to a person.
CREATE TABLE IF NOT EXISTS {database}.daily
(
    day      Date,
    name     LowCardinality(String),
    path     LowCardinality(String),
    device   LowCardinality(String),
    events   UInt64,
    actors   UInt64,
    computed DateTime
)
ENGINE = ReplacingMergeTree(computed)
ORDER BY (day, name, path, device);

-- Works out again every day that got new events lately, however late they arrived.
CREATE MATERIALIZED VIEW IF NOT EXISTS {database}.daily_refresh
REFRESH EVERY 1 HOUR APPEND TO {database}.daily AS
SELECT toDate(at) AS day, name, path, device,
       count() AS events, uniqExact(actor) AS actors, now() AS computed
FROM {database}.events FINAL
WHERE toDate(at) IN (
    SELECT DISTINCT toDate(at) FROM {database}.events WHERE received > now() - INTERVAL 2 HOUR
)
GROUP BY day, name, path, device;

-- Ids whose data was deleted. Kept a little longer than the broker keeps its copies,
-- so that reading those again can't bring anything back.
CREATE TABLE IF NOT EXISTS {database}.erased
(
    actor UUID,
    at    DateTime
)
ENGINE = ReplacingMergeTree(at)
ORDER BY actor
TTL at + INTERVAL 10 DAY;

-- What Flink works out while events arrive. It may send a row again after a crash; the
-- key is the same, so it still counts once.
CREATE TABLE IF NOT EXISTS {database}.visits
(
    actor    UUID,
    started  DateTime64(3, 'UTC'),
    ended    DateTime64(3, 'UTC'),
    tabs     UInt16,
    pages    UInt32,
    events   UInt32,
    troubles UInt32,
    -- Of active use, over all tabs.
    seconds  UInt32
)
ENGINE = ReplacingMergeTree
PARTITION BY toYYYYMM(started)
ORDER BY (actor, started)
TTL toDateTime(started) + INTERVAL 180 DAY;

CREATE TABLE IF NOT EXISTS {database}.alerts
(
    minute DateTime('UTC'),
    kind   LowCardinality(String),
    path   LowCardinality(String),
    times  UInt32,
    people UInt32,
    views  UInt32,
    usual  Float64
)
ENGINE = ReplacingMergeTree
ORDER BY (minute, kind, path)
TTL minute + INTERVAL 180 DAY;
