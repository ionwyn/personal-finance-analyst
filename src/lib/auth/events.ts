import type { AuthEventType } from "@prisma/client";

import { clientAddress } from "@/lib/client-address";
import { logger, safeError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

const DAY_MS = 24 * 60 * 60 * 1000;
export const AUTH_EVENT_DAYS = 180;

/** Notes what happened to someone's sign-in. Failing to note it never blocks the person. */
export async function recordAuthEvent(
  type: AuthEventType,
  { userId, headers }: { userId?: string; headers?: Headers | null }
) {
  const data = {
    type,
    userId,
    ipAddress: headers && clientAddress(headers),
    userAgent: headers?.get("user-agent")?.slice(0, 300),
  };
  await prisma.authEvent
    .create({ data })
    .catch((error) => logger.error({ error: safeError(error), type }, "auth event not recorded"));
}

/** Clears old events and leftovers that no longer open anything. Called by the daily job. */
export async function pruneAuthRecords(now: Date = new Date()) {
  const expired = { where: { expiresAt: { lt: now } } };
  await Promise.all([
    prisma.authEvent.deleteMany({
      where: { createdAt: { lt: new Date(now.getTime() - AUTH_EVENT_DAYS * DAY_MS) } },
    }),
    prisma.authRateLimit.deleteMany({ where: { lastRequest: { lt: now.getTime() - DAY_MS } } }),
    prisma.authSession.deleteMany(expired),
    prisma.authVerification.deleteMany(expired),
    prisma.enrollmentTicket.deleteMany(expired),
  ]);
}
