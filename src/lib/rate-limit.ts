import { createHmac } from "node:crypto";

import { logger, safeError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import {
  countHere,
  refuseOver,
  requestKey,
  type Count,
  type RateLimitOptions,
} from "@/lib/rate-limit-here";

/** The table never holds an address or an id, only something that can't be turned back into one. */
const hashed = (key: string) =>
  createHmac("sha256", process.env.AUTH_SECRET ?? "")
    .update(key)
    .digest("base64url");

/** Counts one more in the database, in a single step, so two servers can't both miss it. */
export async function countShared(key: string, windowMs: number, now = new Date()): Promise<Count> {
  const resetAt = new Date(now.getTime() + windowMs);
  const [row] = await prisma.$queryRaw<{ count: number; resetAt: Date }[]>`
    INSERT INTO "RateLimit" AS r ("key", "count", "resetAt") VALUES (${hashed(key)}, 1, ${resetAt})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN r."resetAt" <= ${now} THEN 1 ELSE r."count" + 1 END,
      "resetAt" = CASE WHEN r."resetAt" <= ${now} THEN EXCLUDED."resetAt" ELSE r."resetAt" END
    RETURNING r."count", r."resetAt"`;
  return { count: row.count, resetAt: row.resetAt.getTime() };
}

/** Takes one back, for something that was counted and then didn't happen. */
export async function uncount(key: string) {
  await prisma.rateLimit.updateMany({
    where: { key: hashed(key), count: { gt: 0 } },
    data: { count: { decrement: 1 } },
  });
}

/**
 * The refusal when this address has asked too often, on any copy of the server, or null.
 * Memory is asked first, so a flood that this copy can see by itself never reaches the
 * database. Memory also takes over when the database doesn't answer.
 */
export async function rateLimitRequest(request: Request, options: RateLimitOptions) {
  const key = requestKey(request, options);
  const here = countHere(key, options.windowMs);
  const refused = refuseOver(options.limit, here);
  if (refused) return refused;

  const shared = await countShared(key, options.windowMs).catch((error: unknown) => {
    logger.warn({ error: safeError(error) }, "rate limits are counted per server for now");
    return here;
  });
  return refuseOver(options.limit, shared);
}

/** Clears counts that no longer matter. Called by the daily job. */
export const pruneRateLimits = (now = new Date()) =>
  prisma.rateLimit.deleteMany({ where: { resetAt: { lt: now } } });
