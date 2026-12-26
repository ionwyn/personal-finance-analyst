import { NextResponse } from "next/server";
import { z } from "zod";

import { parseJson, requireUserTenant } from "@/lib/http";
import { validateRequestOrigin } from "@/lib/origin";
import { prisma } from "@/lib/prisma";
import { alignPayCycles } from "@/lib/cycles/generate";
import { PAY_FREQUENCIES, WEEKEND_RULES } from "@/lib/cycles/pay-rule";
import { reclassifyTenant } from "@/lib/cycles/reclassify";
import { seedCycleDefaultsForTenant } from "@/lib/cycles/seed";
import { LANDING_VALUES } from "@/lib/settings/landing";
import { inVisitorZone } from "@/lib/visitor-zone";

const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => !Number.isNaN(new Date(`${v}T00:00:00.000Z`).getTime()), "Invalid date");

const bodySchema = z.object({
  lastPaycheckDate: dateOnlySchema.nullable().optional(),
  employerMerchantPattern: z.string().nullable().optional(),
  defaultFixedSavings: z.number().min(0).nullable().optional(),
  sweepBuffer: z.number().min(0).nullable().optional(),
  ccPaymentDayOfMonth: z.number().int().min(1).max(31).nullable().optional(),
  payFrequency: z.enum(PAY_FREQUENCIES).optional(),
  payDays: z
    .array(z.number().int().min(1).max(31))
    .max(2)
    .refine((days) => new Set(days).size === days.length, "Pick two different days")
    .optional(),
  payWeekendRule: z.enum(WEEKEND_RULES).optional(),
  defaultLanding: z.enum(LANDING_VALUES).optional(),
  budgetWarnPct: z.number().int().min(0).max(200).optional(),
  budgetAlarmPct: z.number().int().min(0).max(200).optional(),
});

function parseDateOnly(value: string | null | undefined): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error("Invalid date");
  }
  return parsed;
}

export async function PATCH(request: Request) {
  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;

  const auth = await requireUserTenant();
  if ("error" in auth) return auth.error;

  await seedCycleDefaultsForTenant(auth.tenant.id);

  const parsed = await parseJson(request, bodySchema);
  if ("error" in parsed) return parsed.error;
  const { data: body } = parsed;

  const lastPaycheckDate = parseDateOnly(body.lastPaycheckDate);
  const existing = await prisma.userSettings.findUnique({
    where: { tenantId: auth.tenant.id },
    select: { employerMerchantPattern: true },
  });

  const updateData: Record<string, unknown> = {};
  if (lastPaycheckDate !== undefined) updateData.lastPaycheckDate = lastPaycheckDate;
  if (body.employerMerchantPattern !== undefined)
    updateData.employerMerchantPattern = body.employerMerchantPattern?.trim() || null;
  if (body.defaultFixedSavings !== undefined)
    updateData.defaultFixedSavings = body.defaultFixedSavings;
  if (body.sweepBuffer !== undefined) updateData.sweepBuffer = body.sweepBuffer ?? 100;
  if (body.ccPaymentDayOfMonth !== undefined)
    updateData.ccPaymentDayOfMonth = body.ccPaymentDayOfMonth;
  if (body.payFrequency !== undefined) updateData.payFrequency = body.payFrequency;
  if (body.payDays !== undefined) updateData.payDays = [...body.payDays].sort((a, b) => a - b);
  if (body.payWeekendRule !== undefined) updateData.payWeekendRule = body.payWeekendRule;
  if (body.defaultLanding !== undefined) updateData.defaultLanding = body.defaultLanding;
  if (body.budgetWarnPct !== undefined) updateData.budgetWarnPct = body.budgetWarnPct;
  if (body.budgetAlarmPct !== undefined) updateData.budgetAlarmPct = body.budgetAlarmPct;

  const settings = await prisma.userSettings.update({
    where: { tenantId: auth.tenant.id },
    data: updateData,
  });

  // Redraws the cycles, past ones too, if this moved any payday.
  await inVisitorZone(() => alignPayCycles(auth.tenant.id));

  const employerChanged =
    body.employerMerchantPattern !== undefined &&
    (body.employerMerchantPattern?.trim() || null) !== (existing?.employerMerchantPattern ?? null);
  let reclassified = 0;
  if (employerChanged) {
    reclassified = await reclassifyTenant(auth.tenant.id);
  }

  return NextResponse.json({ settings, reclassified });
}
