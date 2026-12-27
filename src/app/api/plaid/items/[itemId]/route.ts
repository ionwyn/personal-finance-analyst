import { NextResponse } from "next/server";

import { passkeyRequired, requireOwnedPlaidItem } from "@/lib/http";
import { setLogContext, withRequestLogging } from "@/lib/logger";
import { validateRequestOrigin } from "@/lib/origin";
import { endPlaidAccess, queueRevocations } from "@/lib/plaid/disconnect";
import { prisma } from "@/lib/prisma";
import { rateLimitRequest } from "@/lib/rate-limit";

/**
 * Unlink a Plaid item: hard-delete it with its data (accounts, transactions, balance
 * snapshots and sync runs cascade off the PlaidItem foreign keys) and end Plaid's
 * access. If Plaid can't be reached, the daily job tries again.
 */
export async function DELETE(request: Request, context: { params: Promise<{ itemId: string }> }) {
  return withRequestLogging(
    request,
    { route: "/api/plaid/items/[itemId]", provider: "plaid" },
    async () => {
      const limited = await rateLimitRequest(request, {
        keyPrefix: "plaid:item-unlink",
        limit: 10,
        windowMs: 60_000,
      });
      if (limited) return limited;

      const invalidOrigin = validateRequestOrigin(request);
      if (invalidOrigin) return invalidOrigin;

      const { itemId } = await context.params;
      const auth = await requireOwnedPlaidItem(itemId, { allowDisconnected: true });
      if (!("item" in auth)) return auth.error;
      if (!auth.session.isFresh) return passkeyRequired();

      setLogContext({ tenantId: auth.tenant.id });

      await prisma.$transaction(async (tx) => {
        await queueRevocations(tx, [auth.item]);
        await tx.plaidItem.delete({ where: { id: auth.item.id } });
      });
      await endPlaidAccess();

      return NextResponse.json({ ok: true });
    }
  );
}
