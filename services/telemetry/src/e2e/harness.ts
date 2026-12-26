import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

// ─── Shared by the end-to-end tests ─────────────────────────────────────────

export function compose(args: string[], input?: string) {
  const result = spawnSync("docker", ["compose", "--profile", "live", ...args], {
    encoding: "utf8",
    input,
    maxBuffer: 256 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error(`docker compose ${args[0]}: ${result.stderr}`);
  return result.stdout.trim();
}

/** Asks ClickHouse directly, so that the answer doesn't depend on the gateway. */
export const ask = (sql: string) =>
  compose([
    "exec",
    "-T",
    "clickhouse",
    "sh",
    "-c",
    `clickhouse-client --user writer --password "$CLICKHOUSE_WRITER_PASSWORD" --query "${sql}"`,
  ]);

let failures = 0;
export function check(what: string, actual: unknown, expected: unknown) {
  const ok = String(actual) === String(expected);
  if (!ok) failures += 1;
  const short = (value: unknown) => String(value).slice(0, 2_000);
  console.log(
    `${ok ? "✓" : "✗"} ${what}${ok ? "" : `: expected ${short(expected)}, got ${short(actual)}`}`
  );
}

/** Asks again until the answer is good enough, and returns the last one either way. */
export async function eventually<T>(
  question: () => T | Promise<T>,
  good: (answer: T) => boolean,
  seconds: number
): Promise<T> {
  const deadline = Date.now() + seconds * 1000;
  for (;;) {
    const answer = await question();
    if (good(answer) || Date.now() > deadline) return answer;
    await sleep(500);
  }
}

export function finish() {
  if (failures === 0) return;
  console.error(`${failures} failed`);
  process.exitCode = 1;
}
