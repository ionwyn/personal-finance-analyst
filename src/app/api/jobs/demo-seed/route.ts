import { NextResponse } from "next/server";

import { isCronAuthorized } from "@/lib/cron";
import { getDeploymentMode } from "@/lib/env";
import { sendHeartbeat } from "@/lib/heartbeat";
import { logger, safeError, withRequestLogging } from "@/lib/logger";
import { rateLimitRequest } from "@/lib/rate-limit";
import { seedMockupDemo } from "@/lib/seed/mockup";

export const maxDuration = 300;

/**
 * Rebuilds the public demo's made-up data with dates counted from today, so the
 * demo never goes stale. Runs daily (vercel.json). It replaces the `demo`
 * workspace and nothing else.
 */
export async function POST(request: Request) {
  // The private deployment shares this repo, and so this cron. Never seed there.
  if (getDeploymentMode() !== "demo") {
    return NextResponse.json({ ok: true, skipped: "not demo" });
  }

  return withRequestLogging(request, { route: "/api/jobs/demo-seed" }, async () => {
    const limited = await rateLimitRequest(request, {
      keyPrefix: "jobs:demo-seed",
      limit: 3,
      windowMs: 60_000,
    });
    if (limited) return limited;

    if (!isCronAuthorized(request.headers, process.env.CRON_SECRET)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    try {
      await seedMockupDemo();
    } catch (error) {
      logger.error({ error: safeError(error) }, "demo seed failed");
      await sendHeartbeat(process.env.DEMO_SEED_HEARTBEAT_URL, false);
      return NextResponse.json({ ok: false }, { status: 500 });
    }

    await sendHeartbeat(process.env.DEMO_SEED_HEARTBEAT_URL, true);
    return NextResponse.json({ ok: true });
  });
}

// Vercel cron calls with GET.
export const GET = POST;
