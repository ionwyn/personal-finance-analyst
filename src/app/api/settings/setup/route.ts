import { NextResponse } from "next/server";
import { z } from "zod";

import { seedCycleDefaultsForTenant } from "@/lib/cycles/seed";
import { parseJson, requireUserTenant } from "@/lib/http";
import { validateRequestOrigin } from "@/lib/origin";
import { prisma } from "@/lib/prisma";
import { MARKED_STEPS } from "@/lib/setup/steps";

const bodySchema = z.union([
  z.object({ step: z.enum(MARKED_STEPS) }),
  z.object({ finished: z.literal(true) }),
]);

/** Ticks off a step of the setup guide, or puts the guide away for good. */
export async function POST(request: Request) {
  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;
  const auth = await requireUserTenant();
  if ("error" in auth) return auth.error;
  const parsed = await parseJson(request, bodySchema);
  if ("error" in parsed) return parsed.error;

  const tenantId = auth.tenant.id;
  await seedCycleDefaultsForTenant(tenantId);
  if ("finished" in parsed.data) {
    await prisma.userSettings.update({
      where: { tenantId },
      data: { setupFinishedAt: new Date() },
    });
  } else {
    const { step } = parsed.data;
    await prisma.userSettings.updateMany({
      where: { tenantId, NOT: { setupStepsDone: { has: step } } },
      data: { setupStepsDone: { push: step } },
    });
  }
  return NextResponse.json({ ok: true });
}
