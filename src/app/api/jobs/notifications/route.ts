import { NextResponse } from "next/server";

import { isCronAuthorized } from "@/lib/cron";
import { getDeploymentMode } from "@/lib/env";
import { sendHeartbeat } from "@/lib/heartbeat";
import { withRequestLogging } from "@/lib/logger";
import { notifyEveryone } from "@/lib/notifications/check";
import { rateLimitRequest } from "@/lib/rate-limit";

export const maxDuration = 300;

/**
 * Looks for news in the daytime. The daily sync also does, but in North America that runs
 * at night. The two times in vercel.json and the sync's own leave nobody without a check.
 */
export async function POST(request: Request) {
  // The demo deployment runs the same schedule, but nobody signs in there.
  if (getDeploymentMode() === "demo") {
    return NextResponse.json({ ok: true, skipped: "demo" });
  }

  return withRequestLogging(request, { route: "/api/jobs/notifications" }, async () => {
    const limited = await rateLimitRequest(request, {
      keyPrefix: "jobs:notifications",
      limit: 20,
      windowMs: 60_000,
    });
    if (limited) return limited;

    if (!isCronAuthorized(request.headers, process.env.CRON_SECRET)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    try {
      await notifyEveryone();
    } catch (error) {
      await sendHeartbeat(process.env.NOTIFICATIONS_HEARTBEAT_URL, false);
      throw error;
    }
    await sendHeartbeat(process.env.NOTIFICATIONS_HEARTBEAT_URL, true);
    return NextResponse.json({ ok: true });
  });
}

export const GET = POST;
