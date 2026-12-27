import { toISODate } from "@/lib/calendar/dates";
import { requireUserTenant } from "@/lib/http";
import { rateLimitRequest } from "@/lib/rate-limit";
import { exportUsage } from "@/lib/telemetry/consent";
import { visitorToday } from "@/lib/visitor-zone";

export const dynamic = "force-dynamic";

/** "Download" under usage tracking in Settings. */
export async function GET(request: Request) {
  const limited = await rateLimitRequest(request, {
    keyPrefix: "usage-export",
    limit: 10,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const auth = await requireUserTenant();
  if ("error" in auth) return auth.error;

  const data = await exportUsage(auth.session.user!.id, auth.tenant.id);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Disposition": `attachment; filename="usage-data-${toISODate(await visitorToday())}.json"`,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}
