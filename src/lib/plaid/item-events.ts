import { SyncSource, type PlaidItem } from "@prisma/client";

import { logger } from "@/lib/logger";
import { upsertPlaidAccounts } from "@/lib/plaid/accounts";
import { getPlaidClient } from "@/lib/plaid/client";
import { disconnectBanks } from "@/lib/plaid/disconnect";
import { syncPlaidItem } from "@/lib/plaid/sync";
import { prisma } from "@/lib/prisma";
import { decryptToken } from "@/lib/security/token-crypto";

/** What Plaid says about a bank itself, rather than about its transactions. */
export type ItemEvent = {
  webhook_code?: string;
  /** When the bank stops working: PENDING_DISCONNECT has the first, PENDING_EXPIRATION the second. */
  disconnect_time?: string;
  consent_expiration_time?: string;
  error?: { error_code?: string } | null;
};

/** Plaid warns about a week ahead, so that's the guess when it leaves out the day. */
const USUAL_NOTICE_MS = 7 * 24 * 60 * 60 * 1000;

function stopsAt(event: ItemEvent): Date {
  const day = new Date(event.disconnect_time ?? event.consent_expiration_time ?? "");
  return Number.isNaN(day.getTime()) ? new Date(Date.now() + USUAL_NOTICE_MS) : day;
}

export async function handleItemEvent(
  item: Pick<PlaidItem, "id" | "tenantId">,
  event: ItemEvent
): Promise<void> {
  logger.info({ itemId: item.id, webhookCode: event.webhook_code }, "plaid item event received");
  const update = (data: Parameters<typeof prisma.plaidItem.updateMany>[0]["data"]) =>
    prisma.plaidItem.updateMany({
      where: { id: item.id, status: { not: "DISCONNECTED" } },
      data,
    });

  switch (event.webhook_code) {
    case "PENDING_DISCONNECT":
    case "PENDING_EXPIRATION":
      await update({ disconnectsAt: stopsAt(event) });
      return;

    case "NEW_ACCOUNTS_AVAILABLE":
      await update({ newAccountsAt: new Date() });
      return;

    case "ERROR":
      // A sync that's running finds out by itself, and its status keeps others from starting.
      await prisma.plaidItem.updateMany({
        where: { id: item.id, status: { in: ["IDLE", "ERROR"] } },
        data: {
          status: "ERROR",
          errorCode: event.error?.error_code ?? "ITEM_ERROR",
          errorMessage: "Plaid reported a problem with this bank.",
        },
      });
      return;

    case "LOGIN_REPAIRED":
      await update({ disconnectsAt: null });
      await syncPlaidItem(item.id, SyncSource.WEBHOOK);
      return;

    case "USER_PERMISSION_REVOKED":
      // Taken away at the bank or in Plaid's portal. Signing in again may not bring it back,
      // but linking the bank again always does, and carries on with the same history.
      await prisma.$transaction((tx) => disconnectBanks(tx, item.tenantId, item.id));
  }
}

/**
 * Someone signed in to their bank again, or chose which accounts to share. That settles both
 * warnings, and it can change the accounts.
 */
export async function bankSignedInAgain(itemId: string): Promise<void> {
  const item = await prisma.plaidItem.findUniqueOrThrow({ where: { id: itemId } });
  const { data } = await getPlaidClient().accountsGet({
    access_token: decryptToken(item.accessTokenEncrypted),
  });
  await upsertPlaidAccounts({ tenantId: item.tenantId, itemId, accounts: data.accounts });
  await prisma.$transaction([
    // Not shared any more: out of the totals, because its balance is no longer kept up.
    prisma.plaidAccount.updateMany({
      where: { itemId, plaidAccountId: { notIn: data.accounts.map((a) => a.account_id) } },
      data: { tracked: false },
    }),
    prisma.plaidItem.update({
      where: { id: itemId },
      data: { disconnectsAt: null, newAccountsAt: null },
    }),
  ]);
}
