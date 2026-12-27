import { NextResponse } from "next/server";
import { z } from "zod";

import { parseJson, passkeyRequired, requireOwnedPlaidItem } from "@/lib/http";
import { setLogContext, withRequestLogging } from "@/lib/logger";
import { validateRequestOrigin } from "@/lib/origin";
import { createUpdateLinkToken } from "@/lib/plaid/client";
import { rateLimitRequest } from "@/lib/rate-limit";
import { decryptToken } from "@/lib/security/token-crypto";

const bodySchema = z.object({ chooseAccounts: z.boolean().optional() }).optional();

/**
 * Create a Link token in update mode so the user can re-authenticate an item
 * that needs it (typically ITEM_LOGIN_REQUIRED → status ERROR), or choose again which
 * accounts it shares. The client opens Plaid Link with this token; on success the
 * existing item is updated in place.
 */
export async function POST(request: Request, context: { params: Promise<{ itemId: string }> }) {
  return withRequestLogging(
    request,
    { route: "/api/plaid/items/[itemId]/update-link-token", provider: "plaid" },
    async () => {
      const limited = await rateLimitRequest(request, {
        keyPrefix: "plaid:update-link-token",
        limit: 10,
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
      const chooseAccounts = parsed.data?.chooseAccounts ?? false;
      // Sharing more accounts is like linking a bank. Repairing one adds nothing.
      if (chooseAccounts && !auth.session.isFresh) return passkeyRequired();

      const userId = auth.session.user?.id;
      if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

      const accessToken = decryptToken(auth.item.accessTokenEncrypted);
      const linkToken = await createUpdateLinkToken(userId, accessToken, { chooseAccounts });
      return NextResponse.json({ link_token: linkToken });
    }
  );
}
