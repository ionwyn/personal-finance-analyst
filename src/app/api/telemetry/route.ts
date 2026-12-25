import { after, NextResponse } from "next/server";

import { parseJson, requireUserTenant } from "@/lib/http";
import { validateRequestOrigin } from "@/lib/origin";
import { rateLimitRequest } from "@/lib/rate-limit";
import { eraseUsage, getActorId } from "@/lib/telemetry/consent";
import {
  forwardToPostHog,
  getUsageSummary,
  isPostHogConfigured,
  recordUsage,
  usageBatchSchema,
  withPrivateSession,
} from "@/lib/telemetry/usage";

export async function POST(request: Request) {
  const limited = rateLimitRequest(request, {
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

  const parsed = await parseJson(request, usageBatchSchema);
  if ("error" in parsed) return parsed.error;

  const batch = withPrivateSession(actorId, parsed.data);
  const saved = await recordUsage({ tenantId: auth.tenant.id, actorId }, batch);
  if (saved && isPostHogConfigured()) after(() => forwardToPostHog(actorId, batch));

  return new NextResponse(null, { status: 204 });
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

  return NextResponse.json({
    deleted: await eraseUsage(auth.session.user!.id, auth.tenant.id),
  });
}
