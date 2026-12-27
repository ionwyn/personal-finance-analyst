import { after, NextResponse } from "next/server";

import { isCronAuthorized } from "@/lib/cron";
import { getDeploymentMode } from "@/lib/env";
import { parseJson } from "@/lib/http";
import { logger, safeError, withRequestLogging } from "@/lib/logger";
import { partSchema, runDailyJob } from "@/lib/plaid/daily-job";
import { rateLimitRequest } from "@/lib/rate-limit";

/** The longest the host allows. The job hands over to a new request before it's up. */
export const maxDuration = 300;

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

      // The scheduler sends nothing. The job sends this when it carries on in a new request.
      const next = await parseJson(request, partSchema.optional(), { allowEmpty: true });
      if ("error" in next) return next.error;
      if (next.data) {
        const part = next.data;
        after(() =>
          runDailyJob(part).catch((error: unknown) =>
            logger.error({ error: safeError(error), part: part.part }, "daily sync failed")
          )
        );
        return NextResponse.json({ ok: true, part: part.part }, { status: 202 });
      }

      const result = await runDailyJob({
        startedAt: new Date().toISOString(),
        part: 1,
        failed: false,
      });
      return NextResponse.json({ ok: true, ...result });
    }
  );
}

export const GET = POST;
