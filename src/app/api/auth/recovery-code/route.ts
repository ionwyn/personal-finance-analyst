import { NextResponse } from "next/server";

import { recordAuthEvent } from "@/lib/auth/events";
import { replaceRecoveryCode } from "@/lib/auth/recovery";
import { requireFreshPasskey } from "@/lib/http";
import { validateRequestOrigin } from "@/lib/origin";

/** Makes a new recovery code. This answer is the only time it can be read. */
export async function POST(request: Request) {
  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;

  const auth = await requireFreshPasskey();
  if ("error" in auth) return auth.error;

  const userId = auth.session.user.id;
  const code = await replaceRecoveryCode(userId);
  await recordAuthEvent("RECOVERY_CODE_CREATED", { userId, headers: request.headers });
  return NextResponse.json({ code }, { headers: { "Cache-Control": "no-store" } });
}
