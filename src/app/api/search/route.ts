import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { getDeploymentMode } from "@/lib/env";
import { rateLimitRequest } from "@/lib/rate-limit";
import { searchTenant } from "@/lib/search/global-search";
import { resolveSessionTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Command-palette typeahead. Mirrors the export route's gating so the public
// demo deployment can search its sandbox tenant while the private one requires
// a signed-in user.
export async function GET(request: Request) {
  const limited = rateLimitRequest(request, { keyPrefix: "search", limit: 120, windowMs: 60_000 });
  if (limited) return limited;

  const session = await getServerSession(authOptions);
  if (getDeploymentMode() === "private" && !session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { tenantId } = await resolveSessionTenant(session);
  const q = new URL(request.url).searchParams.get("q") ?? "";
  if (!tenantId) {
    return NextResponse.json({
      query: q.trim(),
      transactions: [],
      transactionTotal: 0,
      merchants: [],
    });
  }

  return NextResponse.json(await searchTenant(tenantId, q));
}
