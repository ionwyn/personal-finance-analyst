import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// `npm run telemetry:up`: makes the passwords on the first run, then starts the
// containers and waits until they are ready. With `-- --live`, Flink as well.

const folder = dirname(fileURLToPath(import.meta.url));
const envFile = join(folder, ".env");

if (!existsSync(envFile)) {
  const secret = () => randomBytes(32).toString("hex");
  writeFileSync(
    envFile,
    [
      "# Made by npm run telemetry:up. Git ignores this file.",
      "# For the app, copy the next two lines into its own .env.",
      'TELEMETRY_GATEWAY_URL="http://127.0.0.1:8088"',
      `TELEMETRY_GATEWAY_KEY="${secret()}"`,
      "",
      `TELEMETRY_SIMULATOR_KEY="${secret()}"`,
      `CLICKHOUSE_WRITER_PASSWORD="${secret()}"`,
      `CLICKHOUSE_READER_PASSWORD="${secret()}"`,
      "",
    ].join("\n"),
    { mode: 0o600 }
  );
  console.log("Made services/telemetry/.env with new passwords.");
}

const run = (...args) =>
  spawnSync("docker", ["compose", ...args], { cwd: folder, stdio: "inherit" }).status ?? 1;

if (spawnSync("docker", ["info"], { stdio: "ignore" }).status !== 0) {
  console.error("Docker isn't running. Open Docker Desktop, then try again.");
  process.exit(1);
}
const live = process.argv.includes("--live") ? ["--profile", "live"] : [];
process.exit(run(...live, "up", "--detach", "--build", "--wait"));
