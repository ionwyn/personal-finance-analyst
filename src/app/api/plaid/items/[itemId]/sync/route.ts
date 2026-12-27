import { SyncSource } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { parseJson, requireOwnedPlaidItem } from "@/lib/http";
import { setLogContext, withRequestLogging } from "@/lib/logger";
import { validateRequestOrigin } from "@/lib/origin";
import { refreshBalancesForItem } from "@/lib/plaid/accounts";
import { bankSignedInAgain } from "@/lib/plaid/item-events";
import { syncPlaidItem } from "@/lib/plaid/sync";
import { rateLimitRequest } from "@/lib/rate-limit";

/** `signedInAgain`: they just finished signing in to the bank, or choosing its accounts. */
const bodySchema = z.object({ signedInAgain: z.boolean().optional() }).optional();

export async function POST(request: Request, context: { params: Promise<{ itemId: string }> }) {
  return withRequestLogging(
    request,
    { route: "/api/plaid/items/[itemId]/sync", provider: "plaid", syncSource: "manual" },
    async () => {
      const limited = await rateLimitRequest(request, {
        keyPrefix: "plaid:item-sync",
        limit: 12,
        windowMs: 60_000,
      });
      if (limited) return limited;

      const invalidOrigin = validateRequestOrigin(request);
      if (invalidOrigin) return invalidOrigin;

      const { itemId } = await context.params;
      const auth = await requireOwnedPlaidItem(itemId);
      if (!("item" in auth)) return auth.error;

      setLogContext({ tenantId: auth.tenant.id });

      const parsed = await parseJson(request, bodySchema, { allowEmpty: true });
      if ("error" in parsed) return parsed.error;
      if (parsed.data?.signedInAgain) await bankSignedInAgain(auth.item.id);

      const run = await syncPlaidItem(auth.item.id, SyncSource.MANUAL);
      await refreshBalancesForItem(auth.item.id);
      return NextResponse.json({ sync_run: run });
    }
  );
}
