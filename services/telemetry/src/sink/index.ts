import { createPublisher } from "../broker";
import { createNow } from "../now";
import {
  type Dataset,
  DERIVED_GROUP,
  describeError,
  EVENT_TOPICS,
  log,
  requireEnv,
  SINK_GROUP,
} from "../platform";
import { createStore, storeAlerts, storeEvents, storeVisits } from "../store";
import { readMessages } from "./batch";
import { DERIVED_TOPICS, readDerived } from "./derived";
import { runSink } from "./run";

// ─── Queue → ClickHouse and Valkey ──────────────────────────────────────────
// Two readers that don't wait for each other: the events themselves, and what Flink
// makes of them. If this stops halfway, the same messages are stored again, and the
// tables keep one row for each.

const store = createStore("writer");
const now = createNow(requireEnv("VALKEY_URL"));
const deadLetters = createPublisher("sink");
const stopping = new AbortController();
for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, () => stopping.abort());

const shared = { deadLetters, stopping: stopping.signal };

try {
  await Promise.all([
    runSink({
      ...shared,
      group: SINK_GROUP,
      topics: Object.values(EVENT_TOPICS),
      store: async (messages) => {
        const { rows, dead } = readMessages(messages);
        for (const [dataset, list] of rows) await storeEvents(store, dataset, list);
        return dead;
      },
    }),
    runSink({
      ...shared,
      group: DERIVED_GROUP,
      topics: DERIVED_TOPICS,
      store: async (messages) => {
        const { rows, dead } = readDerived(messages);
        for (const [name, { visits, alerts, profiles }] of Object.entries(rows)) {
          const dataset = name as Dataset;
          if (visits.length > 0) await storeVisits(store, dataset, visits);
          if (alerts.length > 0) await storeAlerts(store, dataset, alerts);
          if (profiles.length > 0) await now.save(dataset, profiles);
        }
        return dead;
      },
    }),
  ]);
} catch (error) {
  // Docker starts it again, and it carries on from the last saved progress.
  log("error", "sink stopped", { error: describeError(error) });
  process.exit(1);
}
now.close();
await Promise.allSettled([deadLetters.close(), store.close()]);
process.exit(0);
