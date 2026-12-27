import { SyncRunStatus, SyncSource } from "@prisma/client";
import { NextResponse } from "next/server";

import { isCronAuthorized } from "@/lib/cron";
import { getDeploymentMode } from "@/lib/env";
import { sendHeartbeat } from "@/lib/heartbeat";
import { withRequestLogging } from "@/lib/logger";
import { recordSyncJob, recordSyncRunStatuses } from "@/lib/metrics";
import { rateLimitRequest } from "@/lib/rate-limit";
import { syncAllSnapTradeTenants } from "@/lib/snaptrade/sync";

export async function POST(request: Request) {
  // The demo deployment shares this repo (and its vercel.json crons) but has no
  // real SnapTrade credentials and points at the sandbox DB — never sync there.
  if (getDeploymentMode() === "demo") {
    return NextResponse.json({ ok: true, skipped: "demo" });
  }

  return withRequestLogging(
    request,
    { route: "/api/jobs/snaptrade-sync", provider: "snaptrade", syncSource: "scheduled" },
    async () => {
      const limited = await rateLimitRequest(request, {
        keyPrefix: "jobs:snaptrade-sync",
        limit: 20,
        windowMs: 60_000,
      });
      if (limited) return limited;

      if (!isCronAuthorized(request.headers, process.env.CRON_SECRET)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }

      const startedAt = performance.now();

      try {
        const runs = await syncAllSnapTradeTenants(SyncSource.SCHEDULED);
        const result = runs.some((run) => run.status === SyncRunStatus.ERROR)
          ? "partial_error"
          : "success";

        recordSyncRunStatuses({ provider: "snaptrade", runs, source: SyncSource.SCHEDULED });
        recordSyncJob({
          durationSeconds: (performance.now() - startedAt) / 1000,
          provider: "snaptrade",
          result,
          source: SyncSource.SCHEDULED,
        });

        await sendHeartbeat(process.env.SNAPTRADE_SYNC_HEARTBEAT_URL, result === "success");

        return NextResponse.json({
          ok: true,
          runs: runs.length,
        });
      } catch (error) {
        recordSyncJob({
          durationSeconds: (performance.now() - startedAt) / 1000,
          provider: "snaptrade",
          result: "error",
          source: SyncSource.SCHEDULED,
        });
        await sendHeartbeat(process.env.SNAPTRADE_SYNC_HEARTBEAT_URL, false);
        throw error;
      }
    }
  );
}

export const GET = POST;
