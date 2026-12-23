import { after, NextResponse } from "next/server";

import { parseJson, requireUserTenant } from "@/lib/http";
import { validateRequestOrigin } from "@/lib/origin";
import { prisma } from "@/lib/prisma";
import { rateLimitRequest } from "@/lib/rate-limit";
import {
  forwardToPostHog,
  getUsageSummary,
  isPostHogConfigured,
  isUsageAnalyticsEnabled,
  recordUsage,
  usageBatchSchema,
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

  // Checked here as well as in the browser: a tab opened before the user turned
  // this off may still be sending.
  const tenantId = auth.tenant.id;
  if (!(await isUsageAnalyticsEnabled(tenantId))) return new NextResponse(null, { status: 204 });

  const parsed = await parseJson(request, usageBatchSchema);
  if ("error" in parsed) return parsed.error;

  await recordUsage(tenantId, parsed.data);
  if (isPostHogConfigured()) after(() => forwardToPostHog(tenantId, parsed.data));

  return new NextResponse(null, { status: 204 });
}

export async function GET() {
  const auth = await requireUserTenant();
  if ("error" in auth) return auth.error;
  return NextResponse.json({
    summary: await getUsageSummary(auth.tenant.id),
    sharedWithPostHog: isPostHogConfigured(),
  });
}

/** "Clear history" in Settings. */
export async function DELETE(request: Request) {
  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;

  const auth = await requireUserTenant();
  if ("error" in auth) return auth.error;

  const { count } = await prisma.usageEvent.deleteMany({ where: { tenantId: auth.tenant.id } });
  return NextResponse.json({ deleted: count });
}
