import { Socket } from "node:net";

/**
 * Runs before every test file. Whoever runs the tests may have the real settings loaded, so
 * no test gets to see them: not the bank's keys, not the real database, and no way out to
 * the internet. A test that needs a setting makes one up, and one that needs an answer from
 * another service brings its own.
 */
const REAL_SETTINGS =
  /^(PLAID|SNAPTRADE|OPENAI|VALAFI|TWELVEDATA|FINNHUB|FRED|FMP|ALPHA_VANTAGE|POSTHOG|TELEMETRY_GATEWAY|OLLAMA|OTEL|PUSH)_|^(TOKEN_ENCRYPTION_KEY|AUTH_SECRET|CRON_SECRET|METRICS_TOKEN|BACKUP_PASSPHRASE|ADMIN_EMAILS|OWNER_EMAIL|DEMO_DATABASE_URL|DIRECT_DATABASE_URL)$|(HEARTBEAT_URL|PROXY)$/i;

for (const name of Object.keys(process.env)) {
  if (REAL_SETTINGS.test(name)) delete process.env[name];
}
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgresql://none@localhost:1/none";

const HERE = new Set(["localhost", "127.0.0.1", "::1"]);
const connect = Socket.prototype.connect as (...args: unknown[]) => Socket;

/** `connect` takes (options), (port, host), (path), or what `net.connect` made of those. */
function destination(args: unknown[]): string {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (typeof first === "object" && first !== null) {
    const { host, path } = first as { host?: string; path?: string };
    return path ? "localhost" : (host ?? "localhost");
  }
  return typeof args[1] === "string" ? args[1] : "localhost";
}

Socket.prototype.connect = function (this: Socket, ...args: unknown[]) {
  const host = destination(args);
  if (HERE.has(host)) return connect.apply(this, args);
  process.nextTick(() => this.destroy(new Error(`Tests can't connect to ${host}.`)));
  return this;
} as typeof Socket.prototype.connect;
