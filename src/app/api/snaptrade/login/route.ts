import { NextResponse } from "next/server";
import { z } from "zod";

import {
  parseJson,
  passkeyRequired,
  requireBrokerageTenant,
  requireOwnedSnapTradeConnection,
} from "@/lib/http";
import { setLogContext, withRequestLogging } from "@/lib/logger";
import { validateRequestOrigin } from "@/lib/origin";
import { rateLimitRequest } from "@/lib/rate-limit";
import { createSnapTradeConnectionPortal } from "@/lib/snaptrade/client";

/** `connectionId`: the brokerage to sign in to again. Left out to link another one. */
const bodySchema = z.object({ connectionId: z.string().min(1).optional() }).optional();

export async function POST(request: Request) {
  return withRequestLogging(
    request,
    { route: "/api/snaptrade/login", provider: "snaptrade" },
    async () => {
      const limited = await rateLimitRequest(request, {
        keyPrefix: "snaptrade:login",
        limit: 10,
        windowMs: 60_000,
      });
      if (limited) return limited;

      const invalidOrigin = validateRequestOrigin(request);
      if (invalidOrigin) return invalidOrigin;

      const auth = await requireBrokerageTenant();
      if ("error" in auth) return auth.error;
      if (!auth.session.isFresh) return passkeyRequired();

      setLogContext({ tenantId: auth.tenant.id });

      const parsed = await parseJson(request, bodySchema, { allowEmpty: true });
      if ("error" in parsed) return parsed.error;
      const connectionId = parsed.data?.connectionId;
      if (!connectionId) return NextResponse.json(await createSnapTradeConnectionPortal({}));

      const owned = await requireOwnedSnapTradeConnection(connectionId);
      if (!("connection" in owned)) return owned.error;
      try {
        return NextResponse.json(
          await createSnapTradeConnectionPortal({
            reconnectAuthorizationId: owned.connection.snapTradeAuthorizationId,
          })
        );
      } catch {
        // Already logged. SnapTrade forgets a connection that was removed on its side.
        return NextResponse.json(
          {
            error: "SnapTrade couldn't reopen this connection. Try later, or link it as a new one.",
          },
          { status: 502 }
        );
      }
    }
  );
}
