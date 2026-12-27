import { NextResponse } from "next/server";

import { recordAuthEvent } from "@/lib/auth/events";
import { toISODate } from "@/lib/calendar/dates";
import { passkeyRequired, requireUserTenant } from "@/lib/http";
import { rateLimitRequest } from "@/lib/rate-limit";
import { BACKUP_DATASETS, buildBackup } from "@/lib/settings/backup";
import { visitorToday } from "@/lib/visitor-zone";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const limited = await rateLimitRequest(request, {
    keyPrefix: "backup",
    limit: 10,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const auth = await requireUserTenant();
  if ("error" in auth) return auth.error;
  if (!auth.session.isFresh) return passkeyRequired();

  const requested = new URL(request.url).searchParams.get("dataset") ?? "backup";
  const dataset = BACKUP_DATASETS.find((name) => name === requested);
  if (!dataset) return NextResponse.json({ error: "Unknown dataset" }, { status: 400 });

  const body = JSON.stringify(await buildBackup(auth.tenant.id, dataset), null, 2);
  await recordAuthEvent("DATA_EXPORTED", {
    userId: auth.session.user.id,
    headers: request.headers,
  });
  return new Response(body, {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Disposition": `attachment; filename="finance-${dataset}-${toISODate(await visitorToday())}.json"`,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}
