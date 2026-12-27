import { recordAuthEvent } from "@/lib/auth/events";
import { toISODate } from "@/lib/calendar/dates";
import { exportHabits } from "@/lib/habits/store";
import { passkeyRequired, requireUserTenant } from "@/lib/http";
import { rateLimitRequest } from "@/lib/rate-limit";
import { visitorToday } from "@/lib/visitor-zone";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const limited = await rateLimitRequest(request, {
    keyPrefix: "habits-export",
    limit: 10,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const auth = await requireUserTenant();
  if ("error" in auth) return auth.error;
  if (!auth.session.isFresh) return passkeyRequired();

  const userId = auth.session.user.id;
  const data = await exportHabits(userId);
  await recordAuthEvent("DATA_EXPORTED", { userId, headers: request.headers });
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Disposition": `attachment; filename="habits-${toISODate(await visitorToday())}.json"`,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}
