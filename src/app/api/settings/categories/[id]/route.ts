import { NextResponse } from "next/server";
import { z } from "zod";

import { parseJson, requireUserTenant } from "@/lib/http";
import { validateRequestOrigin } from "@/lib/origin";
import { deleteCategory, renameCategory } from "@/lib/spending/recategorize";

type Context = { params: Promise<{ id: string }> };

const bodySchema = z.object({ name: z.string().max(200) });
const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404 });

export async function PATCH(request: Request, context: Context) {
  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;
  const auth = await requireUserTenant();
  if ("error" in auth) return auth.error;
  const parsed = await parseJson(request, bodySchema);
  if ("error" in parsed) return parsed.error;

  const result = await renameCategory(auth.tenant.id, (await context.params).id, parsed.data.name);
  if (!result) return notFound();
  return "problem" in result
    ? NextResponse.json({ error: result.problem }, { status: 400 })
    : NextResponse.json({ category: result });
}

export async function DELETE(request: Request, context: Context) {
  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;
  const auth = await requireUserTenant();
  if ("error" in auth) return auth.error;
  const deleted = await deleteCategory(auth.tenant.id, (await context.params).id);
  return deleted ? NextResponse.json({ ok: true }) : notFound();
}
