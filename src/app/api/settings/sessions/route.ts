import { NextResponse } from "next/server";

import { requireUserTenant } from "@/lib/http";
import { validateRequestOrigin } from "@/lib/origin";
import { prisma } from "@/lib/prisma";

/** Signs the user out on every device, including this one. */
export async function DELETE(request: Request) {
  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;

  const auth = await requireUserTenant();
  if ("error" in auth) return auth.error;

  const { count } = await prisma.session.deleteMany({
    where: { userId: auth.session.user!.id },
  });
  return NextResponse.json({ signedOut: count });
}
