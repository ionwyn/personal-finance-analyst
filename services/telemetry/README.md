# Event platform

Collects usage events from the app, queues them, and stores them so that questions about them are quick to
answer. It only ever receives events from people who turned usage tracking on.

```
Browser → app (/api/telemetry) → Postgres → gateway → Redpanda → sink → ClickHouse
                                    ↑ events wait here       │  ▲       │
                                      while it is off        ▼  │       └────→ Valkey
                                                            Flink            (who is here now)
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

`npm run telemetry:up -- --live` also starts Flink, for the **Right now** dashboard. It needs about 1.5 GB of extra
memory. To see something happen there, keep a made-up crowd going in a second terminal:

```bash
npm run telemetry:simulate -- --live
```

After 15 minutes it breaks the Planning page for 10 minutes, and an alert should notice.

To connect the app, copy `TELEMETRY_GATEWAY_URL` and `TELEMETRY_GATEWAY_KEY` from `services/telemetry/.env`
into the app's `.env`. While the platform runs on your own computer, the deployed app can't reach it, so its
events wait in Postgres. `npm run telemetry:drain` collects them from the database in `DATABASE_URL`. With `-- --all` it
sends every event again, which fills a platform that is new or has lost its data.

To keep it on all the time, for free, see [Running it on a server](server/README.md).

To delete the stored data as well: `docker compose -f services/telemetry/compose.yml down --volumes`.

## Parts

| Part           | What it does                                                          | Limit         |
| -------------- | --------------------------------------------------------------------- | ------------- |
| **Gateway**    | The only way in. Checks the signature and every event, then queues it | 384 MB, 1 CPU |
| **Redpanda**   | The queue. Speaks Kafka's protocol, so any Kafka client works         | 768 MB, 1 CPU |
| **Sink**       | Moves events from the queue to ClickHouse in large batches            | 384 MB, 1 CPU |
| **ClickHouse** | Stores events by column                                               | 1.5 GB, 2 CPU |
| **Valkey**     | Knows who is here now. In memory only. Speaks Redis's protocol        | 96 MB, ½ CPU  |
| **Flink**      | Optional. Works on events while they arrive, in two containers        | 2.8 GB, 4 CPU |

Nothing starts by itself, and only the gateway has a port, on `127.0.0.1:8088`.

## Promises, and what keeps them

- **Nothing is lost.** Each step confirms only once the next one has the events, and the queue only once they are on
  disk. If one stops, events wait in the step before it: in Postgres for up to 180 days, or in the queue for 7 days or
  384 MB per topic.
- **Nothing counts twice.** Each event has an ID made in the browser. Steps may repeat work after a crash, and
  the `events` table keeps one row for each ID. Read it with `FINAL`.
- **Real and simulated data can't mix.** The key a caller signs with decides the topic and the database. The
  request has no say in it.
- **Deleted stays deleted.** The gateway notes the ID, then deletes its rows. The sink checks that list after
  every write, so a late or repeated event is removed again.
- **Nothing private is kept by accident.** Events that break the contract are counted and dropped by the
  gateway. Only messages the sink can't read are set aside, in `events.dlq.v1`.

## Live processing

`flink/jobs.sql` reads the same queue as the sink and answers three questions while events arrive. The results go back
into the queue, and the sink stores them.

| Question                       | How long it waits for late events | Ends up in          |
| ------------------------------ | --------------------------------- | ------------------- |
| What was one whole visit?      | 15 minutes                        | ClickHouse `visits` |
| Did a page suddenly get worse? | 30 seconds                        | ClickHouse `alerts` |
| Who is here now?               | Not at all                        | Valkey, 30 minutes  |

- **Time is when something happened**, not when it arrived. Events come late and in the wrong order, so each question
  has to choose between answering soon and answering completely. That is what a _watermark_ is: "I don't expect anything
  older than this any more". Anything later than that is left out here, and still counts on the other dashboards.
- **Events are its only clock.** With nobody around, time stands still, so the last visit of the day shows up when the
  next person arrives.
- **It carries on where it was.** Every 10 seconds, Flink saves its place in the queue together with everything it
  remembers (a _checkpoint_). After a crash it goes back to the last one and does the rest again. Rows written twice
  have the same key, so they count once.
- **Changing the SQL starts afresh**, because the old memory may not fit the new question. Visits going on at that
  moment are lost or cut in two.
- **Only the present.** Events that arrive more than 15 minutes late, such as from the outbox, are skipped.

## Questions

The app's dashboards ask through `POST /v1/query`: a name from a fixed list, a dataset, and values that are checked
before use. SQL never travels, and the account that answers can only read. The list is in
`src/lib/telemetry/contract/queries.ts` and the SQL in `src/queries/`.

`src/e2e/recount.ts` works out the same answers from the raw events in plain TypeScript, slowly. The end-to-end
test compares the two, so a mistake in the SQL shows up as a difference.

## Predictions

Two of the questions train a small model each time they are asked, with ClickHouse's own logistic regression. The SQL is
in `src/queries/predictions.ts`.

| Question   | Predicts, for the next two weeks                       | Has to beat                     |
| ---------- | ------------------------------------------------------ | ------------------------------- |
| `leaving`  | Who won't come back                                    | Going by who came last          |
| `nextTool` | Which part of the app someone opens for the first time | Suggesting the most popular one |

Three things keep them honest:

- **They only know the past.** Each example is a person as they were on an earlier day. What they did in the two weeks
  after it is the answer to learn, never an input.
- **They are tested on weeks they haven't seen.** The latest two weeks are kept apart, and so is the week before,
  because its answers overlap with them.
- **They don't learn from themselves.** Tips change what people open. People who followed one are left out, or the model
  would take its own advice for proof.

## Checking all of it

`npm --prefix services/telemetry run test:e2e` checks the promises and the answers against the running platform. It kills the sink
halfway on purpose, and it replaces the simulated data.

`npm --prefix services/telemetry run test:e2e:live` does the same for live processing, on topics of its own. Its events are
late, repeated and out of order, and it kills all of Flink on the way. The visits and alerts have to equal
`src/e2e/recount-live.ts`, which has the luxury of seeing everything at once.

## The simulator

`src/simulator/world.ts` lists everything that is true about the made-up people: how often they come, when
they give up, which page annoys them, and what each experiment really changes. The dashboards should find those numbers again. The same seed gives the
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
docker compose exec flink flink list                          # the running jobs
docker compose exec redpanda rpk topic consume visits.sim.v1  # visits, as Flink finishes them
```

If a job can't start from what it saved, make it forget and start again:

```bash
docker compose exec flink /opt/telemetry/submit.sh --stop live
docker compose exec flink /opt/telemetry/submit.sh live
```

## Changing the contract

The list of allowed events is in `src/lib/telemetry/contract/`, shared by the app and this package. After
adding an event there, TypeScript asks for its columns in `src/store.ts`. Rebuild with `npm run telemetry:up`.
