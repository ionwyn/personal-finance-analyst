import { NextResponse } from "next/server";
import { z } from "zod";

import { parseJson, requireUserTenant } from "@/lib/http";
import { validateRequestOrigin } from "@/lib/origin";
import { readPlanSettings } from "@/lib/planning/getPlanData";
import { prisma } from "@/lib/prisma";

const money = z.number().min(0).max(100_000_000);

const bodySchema = z.strictObject({
  lowBalanceAlert: money.optional(),
  extraDebtPayment: money.optional(),
  currentAge: z.number().int().min(16).max(100).nullable().optional(),
  monthlyContribution: money.nullable().optional(),
  annualSpending: money.nullable().optional(),
  annualReturnPct: z.number().min(0).max(15).optional(),
  inflationPct: z.number().min(0).max(15).optional(),
  withdrawalRatePct: z.number().min(1).max(10).optional(),
});

export async function PATCH(request: Request) {
  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;

  const auth = await requireUserTenant();
  if ("error" in auth) return auth.error;

  const parsed = await parseJson(request, bodySchema);
  if ("error" in parsed) return parsed.error;

  const tenantId = auth.tenant.id;
  const plan = await prisma.financialPlan.upsert({
    where: { tenantId },
    update: parsed.data,
    create: { tenantId, ...parsed.data },
  });
  return NextResponse.json({ settings: readPlanSettings(plan) });
}
