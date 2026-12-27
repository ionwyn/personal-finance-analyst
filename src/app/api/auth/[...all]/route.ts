import { NextResponse } from "next/server";

import { getAuth } from "@/lib/auth/auth";
import { recordAuthEvent } from "@/lib/auth/events";
import { isKnownBrowser, rememberBrowser } from "@/lib/auth/known-browser";
import { authSettingsProblem } from "@/lib/auth/settings";
import { getDeploymentMode } from "@/lib/env";
import { passkeyRequired } from "@/lib/http";
import { withRequestLogging } from "@/lib/logger";
import { tellAboutSecurity } from "@/lib/notifications/security";
import { validateRequestOrigin } from "@/lib/origin";
import { prisma } from "@/lib/prisma";
import { readSession } from "@/lib/session";

/**
 * The only parts of the sign-in library that can be reached. It answers many more
 * addresses, some of which skip checks this app needs, such as removing a passkey.
 */
const ALLOWED = new Set([
  "GET passkey/generate-authenticate-options",
  "POST passkey/verify-authentication",
  "GET passkey/generate-register-options",
  "POST passkey/verify-registration",
  "POST sign-out",
]);

const ADDS_PASSKEY = new Set(["passkey/generate-register-options", "passkey/verify-registration"]);
const SIGNS_IN = new Set(["passkey/verify-authentication", "passkey/verify-registration"]);

async function handle(request: Request) {
  const path = new URL(request.url).pathname.replace("/api/auth/", "");
  if (
    getDeploymentMode() === "demo" ||
    !ALLOWED.has(`${request.method} ${path}`) ||
    authSettingsProblem()
  ) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;

  return withRequestLogging(request, { route: `/api/auth/${path}` }, async () => {
    // Reading it first also deletes a session that has locked or lost access, which the
    // library on its own would still accept.
    const session = await readSession(request.headers);

    // The library drops this check for everyone once a setup link can create a passkey.
    if (session && !session.isFresh && ADDS_PASSKEY.has(path)) return passkeyRequired();

    const response = await getAuth().handler(request);

    if (path === "passkey/verify-authentication") {
      if (!response.ok) {
        await recordAuthEvent("SIGN_IN_FAILED", { headers: request.headers });
      } else if (session) {
        // Confirming with a passkey starts a new session. The old one must not live on.
        await prisma.authSession.deleteMany({ where: { id: session.id } });
      }
    }
    if (SIGNS_IN.has(path) && response.ok && !session) {
      const answer = (await response.clone().json()) as { userId?: string; user?: { id: string } };
      const userId = answer.user?.id ?? answer.userId;
      if (userId) {
        // Whoever made a passkey here is told about that instead.
        const isNew = !ADDS_PASSKEY.has(path) && !isKnownBrowser(request.headers, userId);
        if (isNew) tellAboutSecurity(userId, "new-browser", request.headers);
        rememberBrowser(response, userId);
      }
    }
    if (path === "sign-out" && response.ok && session) {
      await recordAuthEvent("SIGNED_OUT", { userId: session.user.id, headers: request.headers });
    }
    return response;
  });
}

export { handle as GET, handle as POST };
