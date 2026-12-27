import { SyncRunStatus, SyncSource } from "@prisma/client";
import { NextResponse } from "next/server";

import { deleteDeparted } from "@/lib/access/leaving";
import { pruneAuthRecords } from "@/lib/auth/events";
import { isCronAuthorized } from "@/lib/cron";
import { getDeploymentMode } from "@/lib/env";
import { sendHeartbeat } from "@/lib/heartbeat";
import { logger, safeError, withRequestLogging } from "@/lib/logger";
import { recordSyncJob, recordSyncRunStatuses } from "@/lib/metrics";
import { endPlaidAccess } from "@/lib/plaid/disconnect";
import { syncAllPlaidItems } from "@/lib/plaid/sync";
import { pruneRateLimits, rateLimitRequest } from "@/lib/rate-limit";
import { drainToPlatform, isPlatformConfigured } from "@/lib/telemetry/platform";
import { refreshToolModel } from "@/lib/telemetry/tips";
import { pruneUsage } from "@/lib/telemetry/usage";

export async function POST(request: Request) {
  // The demo deployment shares this repo (and its vercel.json crons) but has no
  // real Plaid credentials and points at the sandbox DB — never run a sync there.
  if (getDeploymentMode() === "demo") {
    return NextResponse.json({ ok: true, skipped: "demo" });
  }

  return withRequestLogging(
    request,
    { route: "/api/jobs/plaid-sync", provider: "plaid", syncSource: "scheduled" },
    async () => {
      const limited = await rateLimitRequest(request, {
        keyPrefix: "jobs:plaid-sync",
        limit: 20,
        windowMs: 60_000,
      });
      if (limited) return limited;

      if (!isCronAuthorized(request.headers, process.env.CRON_SECRET)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }

      const startedAt = performance.now();

      try {
        const runs = await syncAllPlaidItems(SyncSource.SCHEDULED);
        const result = runs.some((run) => run.status === SyncRunStatus.ERROR)
          ? "partial_error"
          : "success";

        recordSyncRunStatuses({ provider: "plaid", runs, source: SyncSource.SCHEDULED });
        recordSyncJob({
          durationSeconds: (performance.now() - startedAt) / 1000,
          provider: "plaid",
          result,
          source: SyncSource.SCHEDULED,
        });

        // Housekeeping rides along with the daily job; it must never fail it.
        await pruneUsage().catch((error) =>
          logger.warn({ error: safeError(error) }, "usage pruning failed")
        );
        await pruneAuthRecords().catch((error) =>
          logger.warn({ error: safeError(error) }, "sign-in record pruning failed")
        );
        await pruneRateLimits().catch((error) =>
          logger.warn({ error: safeError(error) }, "rate limit pruning failed")
        );
        await deleteDeparted().catch((error) =>
          logger.error({ error: safeError(error) }, "removed people's data is still here")
        );
        await endPlaidAccess().catch((error) =>
          logger.warn({ error: safeError(error) }, "plaid still has access to removed banks")
        );
        if (isPlatformConfigured()) {
          await drainToPlatform({ maxBatches: 20 }).catch((error) =>
            logger.warn({ error: safeError(error) }, "usage events are still waiting")
          );
          await refreshToolModel().catch((error) =>
            logger.warn({ error: safeError(error) }, "tips keep going by what they last learned")
          );
        }

        await sendHeartbeat(process.env.PLAID_SYNC_HEARTBEAT_URL, result === "success");

        return NextResponse.json({
          ok: true,
          runs: runs.length,
        });
      } catch (error) {
        recordSyncJob({
          durationSeconds: (performance.now() - startedAt) / 1000,
          provider: "plaid",
          result: "error",
          source: SyncSource.SCHEDULED,
        });
        await sendHeartbeat(process.env.PLAID_SYNC_HEARTBEAT_URL, false);
        throw error;
      }
    }
  );
}

export const GET = POST;
