import { prisma } from "@/lib/prisma";

type TenantId = string | null | undefined;

/** Whether a bank was ever linked. Without one there's nothing to add up. */
export async function hasBankAccount(tenantId: TenantId) {
  if (!tenantId) return false;
  return Boolean(
    await prisma.plaidAccount.findFirst({ where: { tenantId }, select: { id: true } })
  );
}

export async function hasBrokerage(tenantId: TenantId) {
  if (!tenantId) return false;
  return Boolean(
    await prisma.snapTradeConnection.findFirst({ where: { tenantId }, select: { id: true } })
  );
}
