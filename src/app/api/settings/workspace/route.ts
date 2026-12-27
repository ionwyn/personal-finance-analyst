import { NextResponse } from "next/server";

import { passkeyRequired, requireUserTenant } from "@/lib/http";
import { withRequestLogging } from "@/lib/logger";
import { validateRequestOrigin } from "@/lib/origin";
import { rateLimitRequest } from "@/lib/rate-limit";
import { mayCloseWorkspace } from "@/lib/tenant";
import { closeWorkspace } from "@/lib/workspace/close";

/** Deleting years of data, after waiting for every bank to be disconnected. */
export const maxDuration = 120;

/** Closes the workspace for good: its data, its connections and the person's own account. */
export async function DELETE(request: Request) {
  return withRequestLogging(request, { route: "/api/settings/workspace" }, async () => {
    const limited = await rateLimitRequest(request, {
      keyPrefix: "workspace:close",
      limit: 5,
      windowMs: 60_000,
    });
    if (limited) return limited;

    const invalidOrigin = validateRequestOrigin(request);
    if (invalidOrigin) return invalidOrigin;

    const auth = await requireUserTenant();
    if ("error" in auth) return auth.error;
    const { user, isFresh } = auth.session;
    if (!mayCloseWorkspace(user.role, auth.tenant)) {
      return NextResponse.json(
        { error: "Only the owner can close this workspace." },
        { status: 403 }
      );
    }
    if (!isFresh) return passkeyRequired();

    return NextResponse.json(await closeWorkspace(user, auth.tenant));
  });
}
