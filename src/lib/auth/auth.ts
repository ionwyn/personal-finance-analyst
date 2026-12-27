import { getAuthenticatorName, passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, getAuthoritativeSessionFromCtx } from "better-auth/api";

import { getAccessRole } from "@/lib/access/access";
import { findTicketHolder, redeemTicket } from "@/lib/auth/enrollment";
import { recordAuthEvent } from "@/lib/auth/events";
import { SESSION_SECONDS } from "@/lib/auth/limits";
import { getAuthSettings, type AuthSettings } from "@/lib/auth/settings";
import { readTicketCookie } from "@/lib/auth/ticket-cookie";
import { logger, safeError } from "@/lib/logger";
import { tellAboutSecurity } from "@/lib/notifications/security";
import { prisma } from "@/lib/prisma";

const refuse = (message: string) => new APIError("FORBIDDEN", { message });
const TICKET_EXPIRED = "This link has expired or was already used. Get a new one and try again.";

/**
 * Passkeys and nothing else: no password, social or email sign-in is switched on.
 *
 * The limits are set here because the library's defaults are looser: sessions that
 * last a week and extend with use, and passkeys that may skip the face, fingerprint
 * or passcode check. `route.ts` decides which of its addresses can be reached.
 */
function createAuth({ origin, passkeyDomain, secret, secure }: AuthSettings) {
  return betterAuth({
    appName: "WYN Financial",
    baseURL: origin,
    basePath: "/api/auth",
    secret,
    database: prismaAdapter(prisma, { provider: "postgresql" }),
    telemetry: { enabled: false },
    logger: {
      log: (level, message, ...details) =>
        logger[level]({ details: details.map(safeError) }, `auth: ${message}`),
    },
    // Kept in the database, because the app can run as several copies at once.
    rateLimit: {
      enabled: true,
      storage: "database",
      modelName: "authRateLimit",
      window: 60,
      max: 30,
    },
    user: { fields: { emailVerified: "emailConfirmed" } },
    account: { modelName: "authAccount" },
    verification: { modelName: "authVerification" },
    session: {
      modelName: "authSession",
      expiresIn: SESSION_SECONDS,
      disableSessionRefresh: true,
      additionalFields: { lastActiveAt: { type: "date", required: false, input: false } },
    },
    advanced: {
      // "__Host-" stops other sites on the same domain from setting these cookies.
      cookiePrefix: secure ? "__Host-wyn" : "wyn",
      useSecureCookies: false,
      defaultCookieAttributes: { secure },
    },
    databaseHooks: {
      session: {
        create: {
          after: ({ userId }, ctx) =>
            recordAuthEvent("SIGNED_IN", { userId, headers: ctx?.headers }),
        },
      },
    },
    plugins: [
      passkey({
        rpID: passkeyDomain,
        rpName: "WYN Financial",
        origin,
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
        registration: {
          // Without a session, a ticket says who this is.
          requireSession: false,
          resolveUser: async ({ ctx }) => {
            const holder = await findTicketHolder(readTicketCookie(ctx.headers));
            if (!holder) throw refuse(TICKET_EXPIRED);
            return { id: holder.id, name: holder.email, displayName: holder.name ?? holder.email };
          },
          afterVerification: async ({ ctx, user, verification }) => {
            let recovered = false;
            // Only now, so cancelling the prompt doesn't use up the ticket.
            if (!(await getAuthoritativeSessionFromCtx(ctx))) {
              const purpose = await redeemTicket(readTicketCookie(ctx.headers), user.id);
              if (!purpose) throw refuse(TICKET_EXPIRED);
              recovered = purpose === "RECOVERY";
              if (recovered) {
                await recordAuthEvent("RECOVERY_CODE_USED", {
                  userId: user.id,
                  headers: ctx.headers,
                });
              }
            }
            await recordAuthEvent("PASSKEY_ADDED", { userId: user.id, headers: ctx.headers });
            const news = recovered ? "recovery-code-used" : "passkey-added";
            tellAboutSecurity(user.id, news, ctx.headers);
            return { name: getAuthenticatorName(verification.registrationInfo?.aaguid) };
          },
        },
        authentication: {
          afterVerification: async ({ ctx, clientData }) => {
            const owner = await prisma.passkey.findUnique({
              where: { credentialID: clientData.id },
              select: { user: { select: { id: true, email: true } } },
            });
            if (!(await getAccessRole(owner?.user.email))) {
              throw refuse("This account no longer has access.");
            }
            // Confirming an action must not quietly switch to another person.
            const current = await getAuthoritativeSessionFromCtx(ctx);
            if (current && current.user.id !== owner?.user.id) {
              throw refuse("That passkey belongs to someone else. Sign out first to use it.");
            }
          },
        },
      }),
    ],
  });
}

let auth: ReturnType<typeof createAuth> | undefined;

/** Made on first use: the build and the demo run without sign-in settings. */
export const getAuth = () => (auth ??= createAuth(getAuthSettings()));
