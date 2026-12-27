import { after, NextResponse } from "next/server";

import { parseJson, requireUserTenant } from "@/lib/http";
import { logger } from "@/lib/logger";
import { validateRequestOrigin } from "@/lib/origin";
import { rateLimitRequest } from "@/lib/rate-limit";
import { eraseUsage, getActorId } from "@/lib/telemetry/consent";
import { browserBatchSchema } from "@/lib/telemetry/contract/schema";
import { forwardSoon, isPlatformConfigured } from "@/lib/telemetry/platform";
import {
  forwardToPostHog,
  getUsageSummary,
  isPostHogConfigured,
  readBatch,
  recordUsage,
} from "@/lib/telemetry/usage";

export async function POST(request: Request) {
  const limited = await rateLimitRequest(request, {
    keyPrefix: "telemetry",
    limit: 60,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;

  const auth = await requireUserTenant();
  if ("error" in auth) return auth.error;

  // The browser's word isn't enough: a tab opened before they turned this off, or on
  // another device, may still be sending. The refusal tells that tab to stop.
  const actorId = await getActorId(auth.session.user!.id);
  if (!actorId) return NextResponse.json({ error: "Usage tracking is off" }, { status: 403 });

  const receivedAt = Date.now();
  const parsed = await parseJson(request, browserBatchSchema);
  if ("error" in parsed) return parsed.error;

  const { records, rejected } = readBatch(actorId, parsed.data, receivedAt);
  if (rejected > 0) logger.warn({ rejected }, "usage events broke the contract");
  if (records.length > 0) {
    const saved = await recordUsage({ tenantId: auth.tenant.id, actorId }, records);
    if (saved && (isPlatformConfigured() || isPostHogConfigured())) {
      after(() => Promise.all([forwardSoon(), forwardToPostHog(actorId, records)]));
    }
  }

  return NextResponse.json({ accepted: records.length, rejected });
}

export async function GET() {
  const auth = await requireUserTenant();
  if ("error" in auth) return auth.error;
  return NextResponse.json(await getUsageSummary(auth.session.user!.id, auth.tenant.id));
}

/** "Delete" under usage tracking in Settings. */
export async function DELETE(request: Request) {
  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;

  const auth = await requireUserTenant();
  if ("error" in auth) return auth.error;

  const deleted = await eraseUsage(auth.session.user!.id, auth.tenant.id);
  if (isPlatformConfigured()) after(() => forwardSoon());
  return NextResponse.json({ deleted });
}
