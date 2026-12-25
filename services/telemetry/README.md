# Event platform

Collects usage events from the app, queues them, and stores them so that questions about them are quick to
answer. It only ever receives events from people who turned usage tracking on.

```
Browser → app (/api/telemetry) → Postgres → gateway → Redpanda → sink → ClickHouse
                                    ↑ events wait here while the platform is off
Simulator ────────────────────────────→ gateway (own key, own topic, own database)
```

## Start and stop

You need Docker running and Node 24.

```bash
npm run telemetry:up        # first run makes services/telemetry/.env with passwords
npm --prefix services/telemetry ci
npm run telemetry:simulate  # about a million made-up events; replaces earlier ones
npm run telemetry:down      # stops everything and keeps the data
```

To connect the app, copy `TELEMETRY_GATEWAY_URL` and `TELEMETRY_GATEWAY_KEY` from `services/telemetry/.env`
into the app's `.env`. While the platform runs on your own computer, the deployed app can't reach it, so its
events wait in Postgres. `npm run telemetry:drain` collects them from the database in `DATABASE_URL`.

To delete the stored data as well: `docker compose -f services/telemetry/compose.yml down --volumes`.

## Parts

| Part           | What it does                                                          | Limit         |
| -------------- | --------------------------------------------------------------------- | ------------- |
| **Gateway**    | The only way in. Checks the signature and every event, then queues it | 384 MB, 1 CPU |
| **Redpanda**   | The queue. Speaks Kafka's protocol, so any Kafka client works         | 768 MB, 1 CPU |
| **Sink**       | Moves events from the queue to ClickHouse in large batches            | 384 MB, 1 CPU |
| **ClickHouse** | Stores events by column                                               | 1.5 GB, 2 CPU |

Nothing starts by itself, and only the gateway has a port, on `127.0.0.1:8088`.

## Promises, and what keeps them

- **Nothing is lost.** Each step confirms only once the next one has the events. If one stops, events wait in
  the step before it: in Postgres for up to 180 days, or in the queue for 7 days or 384 MB per topic.
- **Nothing counts twice.** Each event has an ID made in the browser. Steps may repeat work after a crash, and
  the `events` table keeps one row for each ID. Read it with `FINAL`.
- **Real and simulated data can't mix.** The key a caller signs with decides the topic and the database. The
  request has no say in it.
- **Deleted stays deleted.** The gateway notes the ID, then deletes its rows. The sink checks that list after
  every write, so a late or repeated event is removed again.
- **Nothing private is kept by accident.** Events that break the contract are counted and dropped by the
  gateway. Only messages the sink can't read are set aside, in `events.dlq.v1`.

## Questions

The app's dashboards ask through `POST /v1/query`: a name from a fixed list, a dataset, and values that are checked
before use. SQL never travels, and the account that answers can only read. The list is in
`src/lib/telemetry/contract/queries.ts` and the SQL in `src/queries/`.

`src/queries/recount.ts` works out the same answers from the raw events in plain TypeScript, slowly. The end-to-end
test compares the two, so a mistake in the SQL shows up as a difference.

## Checking all of it

`npm --prefix services/telemetry run test:e2e` checks the promises and the answers against the running platform. It kills the sink
halfway on purpose, and it replaces the simulated data.

## The simulator

`src/simulator/world.ts` lists everything that is true about the made-up people: how often they come, when
they give up, which page annoys them. The dashboards should find those numbers again. The same seed gives the
same people:

```bash
npm run telemetry:simulate -- --people 500 --days 28 --seed 2
```

## Looking inside

```bash
cd services/telemetry
docker compose exec clickhouse sh -c 'clickhouse-client --user writer --password "$CLICKHOUSE_WRITER_PASSWORD"'
docker compose exec redpanda rpk group describe sink.v1       # how far behind the sink is
docker compose exec redpanda rpk topic consume events.dlq.v1  # messages it couldn't read
docker compose logs -f sink
```

## Changing the contract

The list of allowed events is in `src/lib/telemetry/contract/`, shared by the app and this package. After
adding an event there, TypeScript asks for its columns in `src/store.ts`. Rebuild with `npm run telemetry:up`.
