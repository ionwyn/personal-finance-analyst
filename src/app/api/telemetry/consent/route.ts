import { NextResponse } from "next/server";
import { z } from "zod";

import { parseJson, requireUserTenant } from "@/lib/http";
import { validateRequestOrigin } from "@/lib/origin";
import { CONSENT_SOURCES, setConsent } from "@/lib/telemetry/consent";

const bodySchema = z.strictObject({ enabled: z.boolean(), source: z.enum(CONSENT_SOURCES) });

/** Turns usage tracking on or off for the signed-in person only. */
export async function PUT(request: Request) {
  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;

  const auth = await requireUserTenant();
  if ("error" in auth) return auth.error;

  const parsed = await parseJson(request, bodySchema);
  if ("error" in parsed) return parsed.error;

  await setConsent(auth.session.user!.id, parsed.data.enabled, parsed.data.source);
  return NextResponse.json({ enabled: parsed.data.enabled });
}
