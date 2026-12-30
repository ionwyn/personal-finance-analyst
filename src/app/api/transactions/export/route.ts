import { recordAuthEvent } from "@/lib/auth/events";
import { addUtcDays, toISODate } from "@/lib/calendar/dates";
import { getDeploymentMode } from "@/lib/env";
import { passkeyRequired } from "@/lib/http";
import { getSession } from "@/lib/session";
import { getTransactionExportRows, transactionRowsToCsv } from "@/lib/transaction-export";
import { validDay } from "@/lib/transaction-filters";
import { resolveSessionTenant } from "@/lib/tenant";
import { visitorToday } from "@/lib/visitor-zone";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function defaultDateRange(today: Date) {
  return { from: toISODate(addUtcDays(today, -29)), to: toISODate(today) };
}

function filterValue(params: URLSearchParams, key: string) {
  return params.get(key) ?? undefined;
}

export async function GET(request: Request) {
  const session = await getSession();

  // Private deployment: an unauthenticated caller has no tenant — refuse rather
  // than letting resolveSessionTenant's fail-closed empty slug return an empty CSV.
  if (getDeploymentMode() === "private" && !session?.user?.id) {
    return new Response("Unauthorized", { status: 401 });
  }
  if (session && !session.isFresh) return passkeyRequired();

  const { tenantSlug } = await resolveSessionTenant(session);
  const params = new URL(request.url).searchParams;
  const today = await visitorToday();
  const defaults = defaultDateRange(today);

  const rows = await getTransactionExportRows({
    tenantSlug,
    q: filterValue(params, "q"),
    from: validDay(filterValue(params, "from")) ?? defaults.from,
    to: validDay(filterValue(params, "to")) ?? defaults.to,
    category: filterValue(params, "category"),
    account: filterValue(params, "account"),
    bucket: filterValue(params, "bucket"),
    pending: filterValue(params, "pending"),
    amountMin: filterValue(params, "amountMin"),
    amountMax: filterValue(params, "amountMax"),
    includeUntracked: params.get("untracked") === "include",
  });

  if (session) {
    await recordAuthEvent("DATA_EXPORTED", {
      userId: session.user.id,
      headers: request.headers,
    });
  }
  return new Response(transactionRowsToCsv(rows), {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Disposition": `attachment; filename="transactions-${toISODate(today)}.csv"`,
      "Content-Type": "text/csv; charset=utf-8",
    },
  });
}
