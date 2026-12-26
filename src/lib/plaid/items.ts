import { SyncSource } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { getPlaidClient } from "@/lib/plaid/client";
import { refreshAccountsForItem, refreshBalancesForItem } from "@/lib/plaid/accounts";
import { fetchAndCacheInstitutionLogo } from "@/lib/plaid/institution";
import { adoptAccounts, findDisconnectedItem } from "@/lib/plaid/relink";
import { syncPlaidItem } from "@/lib/plaid/sync";
import { encryptToken } from "@/lib/security/token-crypto";
import {
  elapsedMs,
  ensureRequestId,
  logger,
  normalizeSyncSource,
  safeError,
  withLogContext,
} from "@/lib/logger";

export async function exchangeAndStorePlaidItem(input: {
  tenantId: string;
  userId?: string;
  publicToken: string;
  institutionId?: string | null;
  institutionName?: string | null;
  source?: SyncSource;
}) {
  const source = input.source ?? SyncSource.MANUAL;

  return withLogContext(
    {
      requestId: ensureRequestId(),
      provider: "plaid",
      tenantId: input.tenantId,
      syncSource: normalizeSyncSource(source),
    },
    async () => {
      const startedAt = performance.now();
      logger.info("plaid item exchange started");

      try {
        const response = await getPlaidClient().itemPublicTokenExchange({
          public_token: input.publicToken,
        });

        const connection = {
          tenantId: input.tenantId,
          createdById: input.userId,
          accessTokenEncrypted: encryptToken(response.data.access_token),
          institutionId: input.institutionId,
          institutionName: input.institutionName,
        };
        const plaidItemId = response.data.item_id;
        const previous = await findDisconnectedItem(input.tenantId, input.institutionId);
        if (previous) {
          const { data } = await getPlaidClient().accountsGet({
            access_token: response.data.access_token,
          });
          await adoptAccounts(previous.id, data.accounts);
        }
        const item = previous
          ? await prisma.plaidItem.update({
              where: { id: previous.id },
              data: { ...connection, plaidItemId, status: "IDLE" },
            })
          : await prisma.plaidItem.upsert({
              where: { plaidItemId },
              update: { ...connection, errorCode: null, errorMessage: null },
              create: { ...connection, plaidItemId },
            });

        await fetchAndCacheInstitutionLogo(item.id, input.institutionId);
        await refreshAccountsForItem(item.id);
        await syncPlaidItem(item.id, source);
        await refreshBalancesForItem(item.id);

        logger.info(
          {
            duration: elapsedMs(startedAt),
            itemId: item.id,
          },
          "plaid item exchange completed"
        );
        return item;
      } catch (error) {
        logger.error(
          {
            duration: elapsedMs(startedAt),
            error: safeError(error),
          },
          "plaid item exchange failed"
        );
        throw error;
      }
    }
  );
}
