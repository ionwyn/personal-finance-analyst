import { NextResponse } from "next/server";
import { z } from "zod";

import { parseJson, requireUserTenant } from "@/lib/http";
import { validateRequestOrigin } from "@/lib/origin";
import { prisma } from "@/lib/prisma";

const bodySchema = z.object({ key: z.string().min(1).max(300) });

export async function POST(request: Request) {
  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;

  const auth = await requireUserTenant();
  if ("error" in auth) return auth.error;

  const parsed = await parseJson(request, bodySchema);
  if ("error" in parsed) return parsed.error;

  const where = { tenantId: auth.tenant.id, key: parsed.data.key };
  await prisma.insightDismissal.upsert({
    where: { tenantId_key: where },
    update: {},
    create: where,
  });
  return NextResponse.json({ ok: true });
}

/** Undo a dismissal. */
export async function DELETE(request: Request) {
  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;

  const auth = await requireUserTenant();
  if ("error" in auth) return auth.error;

  const parsed = await parseJson(request, bodySchema);
  if ("error" in parsed) return parsed.error;

  await prisma.insightDismissal.deleteMany({
    where: { tenantId: auth.tenant.id, key: parsed.data.key },
  });
  return NextResponse.json({ ok: true });
}
