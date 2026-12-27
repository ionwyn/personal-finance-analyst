import { NextResponse } from "next/server";

import { recordAuthEvent } from "@/lib/auth/events";
import { endSignIns } from "@/lib/auth/passkeys";
import { requireUserTenant } from "@/lib/http";
import { removeDevices } from "@/lib/notifications/devices";
import { validateRequestOrigin } from "@/lib/origin";
import { prisma } from "@/lib/prisma";

/** Signs the user out on every device, including this one, and ends their notifications there. */
export async function DELETE(request: Request) {
  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;

  const auth = await requireUserTenant();
  if ("error" in auth) return auth.error;

  const userId = auth.session.user.id;
  const [{ count }] = await Promise.all([
    endSignIns(prisma, { id: userId }),
    removeDevices(userId, null),
  ]);
  await recordAuthEvent("SIGNED_OUT_EVERYWHERE", { userId, headers: request.headers });
  return NextResponse.json({ signedOut: count });
}
