import { createTopics } from "./broker";
import { log } from "./platform";
import { createStore, createTables } from "./store";

// Runs before the gateway and the sink, and changes nothing that already exists.
const store = createStore("writer");
await Promise.all([createTopics(), createTables(store, "clickhouse/schema.sql")]);
await store.close();
log("info", "topics and tables are ready");
