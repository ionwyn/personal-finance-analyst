import { NextResponse } from "next/server";
import { z } from "zod";

import { parseJson, requireUserTenant } from "@/lib/http";
import { validateRequestOrigin } from "@/lib/origin";
import { createCategory } from "@/lib/spending/recategorize";

const bodySchema = z.object({ name: z.string().max(200) });

export async function POST(request: Request) {
  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;
  const auth = await requireUserTenant();
  if ("error" in auth) return auth.error;
  const parsed = await parseJson(request, bodySchema);
  if ("error" in parsed) return parsed.error;

  const result = await createCategory(auth.tenant.id, parsed.data.name);
  return "problem" in result
    ? NextResponse.json({ error: result.problem }, { status: 400 })
    : NextResponse.json({ category: result });
}
