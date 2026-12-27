import { NextResponse } from "next/server";
import { z } from "zod";

import { ACCESS_ROLES } from "@/lib/access/permissions";
import { teamResponse } from "@/lib/access/response";
import { grantAccess } from "@/lib/access/team";
import { parseJson, passkeyRequired, requirePermission } from "@/lib/http";
import { validateRequestOrigin } from "@/lib/origin";
import { rateLimitRequest } from "@/lib/rate-limit";

const bodySchema = z.strictObject({
  email: z.string().trim().max(254).pipe(z.email()),
  role: z.enum(ACCESS_ROLES),
});

/** Gives someone access. */
export async function POST(request: Request) {
  const limited = await rateLimitRequest(request, {
    keyPrefix: "admin:team",
    limit: 30,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;

  const auth = await requirePermission("team:manage");
  if ("error" in auth) return auth.error;
  if (!auth.session.isFresh) return passkeyRequired();

  const parsed = await parseJson(request, bodySchema);
  if ("error" in parsed) {
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  }
  return teamResponse(await grantAccess(auth.actor, parsed.data));
}
