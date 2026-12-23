import { NextResponse } from "next/server";
import { z } from "zod";

import { parseJson, requireUserTenant } from "@/lib/http";
import { validateRequestOrigin } from "@/lib/origin";
import { prisma } from "@/lib/prisma";

const bodySchema = z
  .object({
    accountId: z.string().min(1).nullable().optional(),
    name: z.string().trim().min(1).max(80),
    balance: z.number().min(0).max(100_000_000).nullable().optional(),
    aprPct: z.number().min(0).max(100),
    minPayment: z.number().min(0).max(1_000_000),
  })
  .refine((body) => body.accountId || body.balance != null, "A debt needs a balance.");

export async function POST(request: Request) {
  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;

  const auth = await requireUserTenant();
  if ("error" in auth) return auth.error;

  const parsed = await parseJson(request, bodySchema);
  if ("error" in parsed) return parsed.error;
  const { accountId, name, balance, aprPct, minPayment } = parsed.data;
  const tenantId = auth.tenant.id;

  if (accountId) {
    const account = await prisma.plaidAccount.findFirst({
      where: { id: accountId, tenantId },
      select: { id: true },
    });
    if (!account) return NextResponse.json({ error: "Account not found" }, { status: 404 });

    // One set of terms per account, so saving again edits them. The balance is
    // left empty on purpose: it always comes from the bank.
    const debt = await prisma.debt.upsert({
      where: { accountId },
      update: { name, aprPct, minPayment },
      create: { tenantId, accountId, name, aprPct, minPayment },
    });
    return NextResponse.json({ debt });
  }

  const debt = await prisma.debt.create({
    data: { tenantId, name, balance, aprPct, minPayment },
  });
  return NextResponse.json({ debt });
}
