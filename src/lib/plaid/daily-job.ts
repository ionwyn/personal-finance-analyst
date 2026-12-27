import { SyncRunStatus, SyncSource } from "@prisma/client";
import { z } from "zod";

import { deleteDeparted } from "@/lib/access/leaving";
import { pruneAuthRecords } from "@/lib/auth/events";
import { getBaseUrl } from "@/lib/env";
import { convertWaiting } from "@/lib/fx/cad";
import { sendHeartbeat } from "@/lib/heartbeat";
import { notifyEveryone, pruneSentNotifications } from "@/lib/notifications/check";
import { logger, safeError } from "@/lib/logger";
import { recordSyncJob, recordSyncRunStatuses } from "@/lib/metrics";
import { syncBanks } from "@/lib/plaid/daily-sync";
import { endPlaidAccess } from "@/lib/plaid/disconnect";
import { pruneRateLimits } from "@/lib/rate-limit";
import { drainToPlatform, isPlatformConfigured } from "@/lib/telemetry/platform";
import { refreshToolModel } from "@/lib/telemetry/tips";
import { pruneUsage } from "@/lib/telemetry/usage";

/**
 * The daily job, in as many parts as it takes. The host ends a request after five minutes,
 * so a part stops taking banks well before that and asks the app for the next part. The last
 * one, which finds no banks left, cleans up and tells the outside monitor how it all went.
 */
const TAKE_BANKS_FOR_MS = 200_000;
/**
 * A stop for a job that would otherwise call itself forever. Vercel has one too, and doesn't
 * say after how many calls. Banks that aren't reached because of either go first tomorrow.
 */
const MAX_PARTS = 20;

export const partSchema = z.strictObject({
  startedAt: z.iso.datetime(),
  part: z.int().min(2).max(MAX_PARTS),
  failed: z.boolean(),
});
export type Part = z.infer<typeof partSchema>;

/** Things that ride along with the daily job. None of them may fail it. */
async function cleanUp() {
  const steps: [string, () => Promise<unknown>][] = [
    ["some amounts are still waiting for a rate", () => convertWaiting()],
    ["usage pruning failed", pruneUsage],
    ["sign-in record pruning failed", () => pruneAuthRecords()],
    ["rate limit pruning failed", () => pruneRateLimits()],
    ["removed people's data is still here", deleteDeparted],
    ["plaid still has access to removed banks", endPlaidAccess],
    ["old notifications are still remembered", () => pruneSentNotifications()],
    ["nobody was told what the sync found", () => notifyEveryone()],
  ];
  if (isPlatformConfigured()) {
    steps.push(
      ["usage events are still waiting", () => drainToPlatform({ maxBatches: 20 })],
      ["tips keep going by what they last learned", refreshToolModel]
    );
  }
  for (const [problem, step] of steps) {
    await step().catch((error: unknown) => logger.error({ error: safeError(error) }, problem));
  }
}

/** Asks the app to carry on in a new request, which answers at once and works afterwards. */
async function startPart(next: Part) {
  const response = await fetch(`${getBaseUrl()}/api/jobs/plaid-sync`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.CRON_SECRET}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(next),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`The next part answered ${response.status}`);
}

export async function runDailyJob(
  { startedAt, part, failed }: Omit<Part, "part"> & { part: number },
  takeBanksForMs = TAKE_BANKS_FOR_MS
) {
  const began = performance.now();
  const isTimeUp = () => performance.now() - began >= takeBanksForMs;
  const record = (result: "success" | "partial_error" | "error") =>
    recordSyncJob({
      durationSeconds: (performance.now() - began) / 1000,
      provider: "plaid",
      result,
      source: SyncSource.SCHEDULED,
    });
  const report = (ok: boolean) => sendHeartbeat(process.env.PLAID_SYNC_HEARTBEAT_URL, ok);

  try {
    const runs = await syncBanks({ since: new Date(startedAt), isTimeUp });
    const hadErrors = runs.some((run) => run.status === SyncRunStatus.ERROR);
    recordSyncRunStatuses({ provider: "plaid", runs, source: SyncSource.SCHEDULED });
    record(hadErrors ? "partial_error" : "success");

    let failedSoFar = failed || hadErrors;
    if (isTimeUp()) {
      try {
        await startPart(partSchema.parse({ startedAt, part: part + 1, failed: failedSoFar }));
        logger.info({ part, runs: runs.length }, "daily sync carries on in another part");
        return { runs: runs.length, continues: true };
      } catch (error) {
        // The banks that are left go first tomorrow.
        logger.error({ part, error: safeError(error) }, "daily sync couldn't carry on");
        failedSoFar = true;
      }
    }

    await cleanUp();
    await report(!failedSoFar);
    return { runs: runs.length, continues: false };
  } catch (error) {
    record("error");
    await report(false);
    throw error;
  }
}
