import type { Prisma } from "@prisma/client";

import { logger, safeError } from "@/lib/logger";
import { removePlaidItem } from "@/lib/plaid/client";
import { getPlaidErrorCode } from "@/lib/plaid/errors";
import { prisma } from "@/lib/prisma";
import { decryptToken } from "@/lib/security/token-crypto";

/**
 * Ending Plaid's access to a bank. The token is set aside in the same transaction that
 * removes the bank here, so a failed request to Plaid can't leave it connected unnoticed.
 */

/** Plaid's way of saying there is nothing left to end. */
const ALREADY_ENDED = new Set(["ITEM_NOT_FOUND", "INVALID_ACCESS_TOKEN"]);

export async function queueRevocations(
  db: Prisma.TransactionClient,
  items: { accessTokenEncrypted: string }[]
) {
  await db.plaidRevocation.createMany({
    data: items
      .filter((item) => item.accessTokenEncrypted)
      .map(({ accessTokenEncrypted }) => ({ accessTokenEncrypted })),
  });
}

/** Stops every bank in a workspace from syncing and keeps what was already collected. */
export async function disconnectBanks(db: Prisma.TransactionClient, tenantId: string) {
  const connected = { tenantId, status: { not: "DISCONNECTED" as const } };
  const items = await db.plaidItem.findMany({
    where: connected,
    select: { accessTokenEncrypted: true },
  });
  await queueRevocations(db, items);
  await db.plaidItem.updateMany({
    where: connected,
    data: {
      status: "DISCONNECTED",
      accessTokenEncrypted: "",
      syncCursor: null,
      errorCode: null,
      errorMessage: null,
    },
  });
}

/** Asks Plaid to end every connection still waiting. Whatever fails waits for the daily job. */
export async function endPlaidAccess() {
  const waiting = await prisma.plaidRevocation.findMany({ orderBy: { createdAt: "asc" } });
  await Promise.all(
    waiting.map(async ({ id, accessTokenEncrypted }) => {
      try {
        await removePlaidItem(decryptToken(accessTokenEncrypted));
      } catch (error) {
        if (!ALREADY_ENDED.has(getPlaidErrorCode(error) ?? "")) {
          logger.warn({ id, error: safeError(error) }, "plaid still has access to a removed bank");
          return;
        }
      }
      await prisma.plaidRevocation.deleteMany({ where: { id } });
    })
  );
}
