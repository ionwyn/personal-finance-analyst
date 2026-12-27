import { NextResponse } from "next/server";
import { z } from "zod";

import { teamResponse } from "@/lib/access/response";
import { createInvite } from "@/lib/access/team";
import { parseJson, passkeyRequired, requirePermission } from "@/lib/http";
import { validateRequestOrigin } from "@/lib/origin";
import { rateLimitRequest } from "@/lib/rate-limit";

const bodySchema = z.strictObject({ email: z.string().trim().max(254) });

/** Makes a one-time link for someone's first passkey. Their earlier link stops working. */
export async function POST(request: Request) {
  const refused =
    (await rateLimitRequest(request, { keyPrefix: "admin:invite", limit: 30, windowMs: 60_000 })) ??
    validateRequestOrigin(request);
  if (refused) return refused;

  const auth = await requirePermission("team:manage");
  if ("error" in auth) return auth.error;
  if (!auth.session.isFresh) return passkeyRequired();

  const parsed = await parseJson(request, bodySchema);
  if ("error" in parsed) return parsed.error;

  const invite = await createInvite(auth.actor, parsed.data.email);
  if (!invite.ok) return teamResponse(invite);
  return NextResponse.json({ url: invite.url }, { headers: { "Cache-Control": "no-store" } });
}
