import { NextResponse } from "next/server";
import { z } from "zod";

import { parseJson, requireUserTenant } from "@/lib/http";
import { validateRequestOrigin } from "@/lib/origin";
import { changeCategory, countMerchant } from "@/lib/spending/recategorize";

type Context = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  /** Null puts it back in the bank's category. */
  category: z.string().min(1).max(100).nullable(),
  everywhere: z.boolean(),
});

/** How many other transactions "all of this merchant" would change. */
export async function GET(_request: Request, context: Context) {
  const auth = await requireUserTenant();
  if ("error" in auth) return auth.error;
  const found = await countMerchant(auth.tenant.id, (await context.params).id);
  return found
    ? NextResponse.json(found)
    : NextResponse.json({ error: "Not found" }, { status: 404 });
}

export async function PUT(request: Request, context: Context) {
  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;
  const auth = await requireUserTenant();
  if ("error" in auth) return auth.error;
  const parsed = await parseJson(request, bodySchema);
  if ("error" in parsed) return parsed.error;

  const result = await changeCategory(auth.tenant.id, (await context.params).id, parsed.data);
  return "problem" in result
    ? NextResponse.json({ error: result.problem }, { status: result.status })
    : NextResponse.json(result);
}
