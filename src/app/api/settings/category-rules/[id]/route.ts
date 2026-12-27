import { NextResponse } from "next/server";

import { requireUserTenant } from "@/lib/http";
import { validateRequestOrigin } from "@/lib/origin";
import { deleteCategoryRule } from "@/lib/spending/recategorize";

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;
  const auth = await requireUserTenant();
  if ("error" in auth) return auth.error;
  const deleted = await deleteCategoryRule(auth.tenant.id, (await context.params).id);
  return deleted
    ? NextResponse.json({ ok: true })
    : NextResponse.json({ error: "Not found" }, { status: 404 });
}
