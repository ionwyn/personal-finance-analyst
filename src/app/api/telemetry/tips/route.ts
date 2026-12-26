import { NextResponse } from "next/server";

import { requireUserTenant } from "@/lib/http";
import { validateRequestOrigin } from "@/lib/origin";
import { hideTips } from "@/lib/telemetry/tips";

/** Stops showing tips to the signed-in person. */
export async function DELETE(request: Request) {
  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;

  const auth = await requireUserTenant();
  if ("error" in auth) return auth.error;

  await hideTips(auth.session.user!.id);
  return NextResponse.json({ ok: true });
}
