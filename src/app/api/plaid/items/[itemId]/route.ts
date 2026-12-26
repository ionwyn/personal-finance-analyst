import { NextResponse } from "next/server";

import { passkeyRequired, requireOwnedPlaidItem } from "@/lib/http";
import { setLogContext, withRequestLogging } from "@/lib/logger";
import { validateRequestOrigin } from "@/lib/origin";
import { revokePlaidItem } from "@/lib/plaid/items";
import { prisma } from "@/lib/prisma";
import { rateLimitRequest } from "@/lib/rate-limit";

/**
 * Unlink a Plaid item: revoke the access token with Plaid (`/item/remove`),
 * then hard-delete the item and its data. Accounts, transactions, balance
 * snapshots, and sync runs cascade off the PlaidItem foreign keys.
 *
 * Plaid revocation is best-effort — if the token is already invalid or Plaid
 * is unreachable, we still purge the local rows so the connection is removed.
 */
export async function DELETE(request: Request, context: { params: Promise<{ itemId: string }> }) {
  return withRequestLogging(
    request,
    { route: "/api/plaid/items/[itemId]", provider: "plaid" },
    async () => {
      const limited = rateLimitRequest(request, {
        keyPrefix: "plaid:item-unlink",
        limit: 10,
        windowMs: 60_000,
      });
      if (limited) return limited;

      const invalidOrigin = validateRequestOrigin(request);
      if (invalidOrigin) return invalidOrigin;

      const { itemId } = await context.params;
      const auth = await requireOwnedPlaidItem(itemId);
      if (!("item" in auth)) return auth.error;
      if (!auth.session.isFresh) return passkeyRequired();

      setLogContext({ tenantId: auth.tenant.id });

      await revokePlaidItem(auth.item);
      await prisma.plaidItem.delete({ where: { id: auth.item.id } });

      return NextResponse.json({ ok: true });
    }
  );
}
