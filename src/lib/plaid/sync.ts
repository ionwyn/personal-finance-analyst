import { PlaidItemStatus, Prisma, SyncRunStatus, SyncSource, TenantKind } from "@prisma/client";
import type { RemovedTransaction, Transaction } from "plaid";

import { prisma } from "@/lib/prisma";
import { withSpan } from "@/lib/telemetry/span";
import { decryptToken } from "@/lib/security/token-crypto";
import { getPlaidClient } from "@/lib/plaid/client";
import { fetchAndCacheInstitutionLogo } from "@/lib/plaid/institution";
import {
  errorMessage,
  getPlaidErrorCode,
  getPlaidRequestId,
  isTransactionsMutationDuringPagination,
} from "@/lib/plaid/errors";
import { normalizeTransaction, summarizeTransactionChanges } from "@/lib/plaid/normalize";
import { refreshAccountsForItem, refreshBalancesForItem } from "@/lib/plaid/accounts";
import { fetchAndStoreRecurring, shouldFetchRecurring } from "@/lib/plaid/recurring";
import { getPlaidEnv, isPlaidRecurringEnabled } from "@/lib/env";
import {
  amountInCad,
  convertWaiting,
  foreignCurrency,
  loadCadRates,
  type CadRates,
} from "@/lib/fx/cad";
import { classifyTransaction, type ClassifyContext } from "@/lib/cycles/classify";
import { loadClassifyContext } from "@/lib/cycles/context";
import { alignPayCycles, ensureCycleForDate } from "@/lib/cycles/generate";
import { recomputeCycleTotals } from "@/lib/cycles/recomputeTotals";
import { reconcileSweeps } from "@/lib/cycles/sweepReconcile";
import {
  elapsedMs,
  ensureRequestId,
  logger,
  normalizeSyncSource,
  safeError,
  withLogContext,
} from "@/lib/logger";
import { dropReplacedTransactions } from "@/lib/plaid/relink";
import { chooseCategory, findRule, merchantKey, type Rule } from "@/lib/spending/choices";
import { loadCategoryRules, sortAgain } from "@/lib/spending/recategorize";
import { ACTIVE_LOCK_MS, recoverStuckSyncEntities } from "@/lib/sync/lifecycle";

const PAGE_SIZE = 500;

type CycleSyncState = {
  context: ClassifyContext;
  affectedCycleIds: Set<string>;
  errors: string[];
};

type PlaidItemWithTenant = Prisma.PlaidItemGetPayload<{ include: { tenant: true } }>;

async function applyAddedOrModified(input: {
  tenantId: string;
  itemId: string;
  transaction: Transaction;
  rules: Rule[];
  rates: CadRates;
  cycleState?: CycleSyncState;
}) {
  const normalized = normalizeTransaction(input.transaction);
  const amounts = amountInCad(normalized, input.rates);
  const account = await prisma.plaidAccount.findUnique({
    where: { plaidAccountId: normalized.plaidAccountId },
    select: { id: true, tracked: true },
  });

  if (!account) {
    throw new Error(
      `Missing Plaid account ${normalized.plaidAccountId} for transaction ${normalized.plaidTransactionId}`
    );
  }

  // Untracked accounts are excluded everywhere — do not store their transactions.
  if (!account.tracked) return;

  const existing = await prisma.plaidTransaction.findUnique({
    where: { plaidTransactionId: normalized.plaidTransactionId },
    select: { txnType: true, categoryPrimary: true, categorySource: true, updatedAt: true },
  });

  // A pending transaction comes back under a new id once it's posted. What was picked for it stays.
  const before =
    existing ??
    (normalized.pendingTransactionId
      ? await prisma.plaidTransaction.findUnique({
          where: { plaidTransactionId: normalized.pendingTransactionId },
          select: { categoryPrimary: true, categorySource: true },
        })
      : null);
  const bank = { primary: normalized.categoryPrimary, detailed: normalized.categoryDetailed };
  const category = chooseCategory(
    bank,
    before?.categorySource === "user" ? { category: before.categoryPrimary } : null,
    findRule(input.rules, {
      merchant: merchantKey(normalized),
      amount: Number(normalized.amount),
      bank,
    })
  );

  const cycleFields: { cycleId?: string; txnType?: string } = {};

  if (input.cycleState) {
    try {
      const cycle = await ensureCycleForDate(input.tenantId, normalized.date);
      cycleFields.cycleId = cycle.id;
      input.cycleState.affectedCycleIds.add(cycle.id);

      const classified = classifyTransaction(
        {
          amount: normalized.amount,
          merchantName: normalized.merchantName,
          name: normalized.name,
          ...category,
          existingTxnType: existing?.txnType ?? null,
        },
        input.cycleState.context
      );
      cycleFields.txnType = classified.txnType;
    } catch (error) {
      input.cycleState.errors.push(
        `classify ${normalized.plaidTransactionId}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  await prisma.plaidTransaction.upsert({
    where: {
      plaidTransactionId: normalized.plaidTransactionId,
      // If someone changed it since it was read, this fails and saveTransaction starts over.
      ...(existing ? { updatedAt: existing.updatedAt } : {}),
    },
    update: {
      accountId: account.id,
      pendingTransactionId: normalized.pendingTransactionId,
      name: normalized.name,
      merchantName: normalized.merchantName,
      ...amounts,
      isoCurrencyCode: normalized.isoCurrencyCode,
      unofficialCurrencyCode: normalized.unofficialCurrencyCode,
      date: normalized.date,
      authorizedDate: normalized.authorizedDate,
      datetime: normalized.datetime,
      authorizedDatetime: normalized.authorizedDatetime,
      paymentChannel: normalized.paymentChannel,
      ...category,
      categoryConfidence: normalized.categoryConfidence,
      pending: normalized.pending,
      removed: false,
      raw: normalized.raw,
      ...cycleFields,
    },
    create: {
      tenantId: input.tenantId,
      itemId: input.itemId,
      accountId: account.id,
      plaidTransactionId: normalized.plaidTransactionId,
      pendingTransactionId: normalized.pendingTransactionId,
      name: normalized.name,
      merchantName: normalized.merchantName,
      ...amounts,
      isoCurrencyCode: normalized.isoCurrencyCode,
      unofficialCurrencyCode: normalized.unofficialCurrencyCode,
      date: normalized.date,
      authorizedDate: normalized.authorizedDate,
      datetime: normalized.datetime,
      authorizedDatetime: normalized.authorizedDatetime,
      paymentChannel: normalized.paymentChannel,
      ...category,
      categoryConfidence: normalized.categoryConfidence,
      pending: normalized.pending,
      raw: normalized.raw,
      ...cycleFields,
    },
  });
}

/**
 * Someone can change their payday or a category while a sync runs. Then the pay cycle just
 * looked up may be gone, or the transaction isn't what it was. Either way, it's read again.
 */
async function saveTransaction(input: Parameters<typeof applyAddedOrModified>[0], tries = 5) {
  try {
    await applyAddedOrModified(input);
  } catch (error) {
    const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : null;
    if (tries <= 1 || !code || !["P2002", "P2003", "P2034"].includes(code)) throw error;
    await saveTransaction(input, tries - 1);
  }
}

async function applyRemoved(transaction: RemovedTransaction, cycleState?: CycleSyncState) {
  if (cycleState) {
    const existing = await prisma.plaidTransaction.findUnique({
      where: { plaidTransactionId: transaction.transaction_id },
      select: { cycleId: true },
    });
    if (existing?.cycleId) cycleState.affectedCycleIds.add(existing.cycleId);
  }

  await prisma.plaidTransaction.updateMany({
    where: {
      plaidTransactionId: transaction.transaction_id,
    },
    data: {
      removed: true,
    },
  });
}

async function applyTransactionChanges(input: {
  tenantId: string;
  itemId: string;
  added: Transaction[];
  modified: Transaction[];
  removed: RemovedTransaction[];
  rules: Rule[];
  cycleState?: CycleSyncState;
}) {
  const transactions = [...input.added, ...input.modified];
  const rates = await loadCadRates(
    transactions.map(normalizeTransaction).map((transaction) => ({
      currency: foreignCurrency(transaction),
      day: transaction.date,
    }))
  );
  for (const transaction of transactions) {
    await saveTransaction({
      tenantId: input.tenantId,
      itemId: input.itemId,
      transaction,
      rules: input.rules,
      rates,
      cycleState: input.cycleState,
    });
  }

  for (const transaction of input.removed) {
    await applyRemoved(transaction, input.cycleState);
  }

  return summarizeTransactionChanges(input);
}

export async function syncPlaidItem(itemId: string, source: SyncSource) {
  const item = await prisma.plaidItem.findUniqueOrThrow({
    where: { id: itemId },
    include: { tenant: true },
  });

  return withLogContext(
    {
      requestId: ensureRequestId(),
      provider: "plaid",
      tenantId: item.tenantId,
      syncSource: normalizeSyncSource(source),
    },
    async () =>
      withSpan("plaid.sync", { "sync.source": normalizeSyncSource(source) }, () =>
        syncPlaidItemWithContext(item, source)
      )
  );
}

async function syncPlaidItemWithContext(item: PlaidItemWithTenant, source: SyncSource) {
  const startedAt = performance.now();
  logger.info({ itemId: item.id }, "plaid sync started");
  // It can be disconnected while this runs, and must then stay that way.
  const stillConnected = { id: item.id, status: { not: PlaidItemStatus.DISCONNECTED } };

  const lockResult = await prisma.plaidItem.updateMany({
    where: {
      id: item.id,
      OR: [
        { status: { in: [PlaidItemStatus.IDLE, PlaidItemStatus.ERROR] } },
        {
          status: PlaidItemStatus.SYNCING,
          updatedAt: { lt: new Date(Date.now() - ACTIVE_LOCK_MS) },
        },
      ],
    },
    data: {
      status: PlaidItemStatus.SYNCING,
      errorCode: null,
      errorMessage: null,
    },
  });

  if (lockResult.count === 0) {
    const skippedRun = await prisma.syncRun.create({
      data: {
        tenantId: item.tenantId,
        itemId: item.id,
        source,
        status: SyncRunStatus.SKIPPED,
        completedAt: new Date(),
        errorMessage: "Skipped: another sync is in progress.",
      },
    });
    logger.info(
      {
        duration: elapsedMs(startedAt),
        itemId: item.id,
        status: skippedRun.status,
      },
      "plaid sync skipped"
    );
    return skippedRun;
  }

  await fetchAndCacheInstitutionLogo(item.id, item.institutionId);

  const run = await prisma.syncRun.create({
    data: {
      tenantId: item.tenantId,
      itemId: item.id,
      source,
      status: SyncRunStatus.RUNNING,
    },
  });

  let addedCount = 0;
  let modifiedCount = 0;
  let removedCount = 0;
  let accountsCount = 0;
  let requestId: string | undefined;
  let cycleState: CycleSyncState | undefined;

  try {
    try {
      // Before the first sync, this also adds the starter rules that sorting relies on.
      await alignPayCycles(item.tenantId);
      const context = await loadClassifyContext(item.tenantId);
      cycleState = { context, affectedCycleIds: new Set(), errors: [] };
    } catch (error) {
      // Classification is non-fatal — log the failure but proceed with the raw sync.
      logger.warn({ error: safeError(error) }, "failed to load cycle classification context");
    }

    await convertWaiting(item.tenantId).catch((error) =>
      logger.warn({ error: safeError(error) }, "some amounts are still waiting for a rate")
    );
    const rules = await loadCategoryRules(item.tenantId);
    const accessToken = decryptToken(item.accessTokenEncrypted);
    accountsCount = await refreshAccountsForItem(item.id);

    const client = getPlaidClient();
    const originalCursor = item.syncCursor ?? undefined;
    let cursor = originalCursor;
    let nextCursor = originalCursor;
    let hasMore = true;
    let mutationRestarts = 0;

    while (hasMore) {
      try {
        const response = await client.transactionsSync({
          access_token: accessToken,
          cursor,
          count: PAGE_SIZE,
        });

        const changes = await applyTransactionChanges({
          tenantId: item.tenantId,
          itemId: item.id,
          added: response.data.added,
          modified: response.data.modified,
          removed: response.data.removed,
          rules,
          cycleState,
        });

        addedCount += changes.addedCount;
        modifiedCount += changes.modifiedCount;
        removedCount += changes.removedCount;
        nextCursor = response.data.next_cursor;
        cursor = response.data.next_cursor;
        hasMore = response.data.has_more;
        requestId = response.data.request_id;
      } catch (error) {
        if (isTransactionsMutationDuringPagination(error) && mutationRestarts < 2) {
          mutationRestarts += 1;
          cursor = originalCursor;
          nextCursor = originalCursor;
          hasMore = true;
          addedCount = 0;
          modifiedCount = 0;
          removedCount = 0;
          if (cycleState) {
            cycleState.affectedCycleIds.clear();
            cycleState.errors.length = 0;
          }
          continue;
        }
        throw error;
      }
    }

    await dropReplacedTransactions(item.id);
    // A merchant's category changed while this ran, so what was saved after that missed it.
    const rulesNow = await loadCategoryRules(item.tenantId);
    if (JSON.stringify(rulesNow) !== JSON.stringify(rules)) await sortAgain(item.tenantId);

    if (cycleState && cycleState.affectedCycleIds.size > 0) {
      try {
        await recomputeCycleTotals(item.tenantId, [...cycleState.affectedCycleIds]);
      } catch (error) {
        cycleState.errors.push(
          `recomputeCycleTotals: ${error instanceof Error ? error.message : String(error)}`
        );
      }

      try {
        await reconcileSweeps(item.tenantId, Array.from(cycleState.affectedCycleIds));
      } catch (error) {
        cycleState.errors.push(
          `reconcileSweeps: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }

    await prisma.plaidItem.updateMany({
      where: stillConnected,
      data: {
        syncCursor: nextCursor,
        lastSyncAt: new Date(),
        status: PlaidItemStatus.IDLE,
      },
    });

    const cycleErrorMessage = cycleState?.errors.length
      ? cycleState.errors.slice(0, 5).join("; ")
      : null;

    const updatedRun = await prisma.syncRun.update({
      where: { id: run.id },
      data: {
        status: SyncRunStatus.SUCCESS,
        completedAt: new Date(),
        addedCount,
        modifiedCount,
        removedCount,
        accountsCount,
        plaidRequestId: requestId,
        errorMessage: cycleErrorMessage,
      },
    });
    logger.info(
      {
        duration: elapsedMs(startedAt),
        itemId: item.id,
        status: updatedRun.status,
        addedCount,
        modifiedCount,
        removedCount,
        accountsCount,
        providerRequestId: requestId,
        cycleErrorsCount: cycleState?.errors.length ?? 0,
      },
      "plaid sync completed"
    );
    return updatedRun;
  } catch (error) {
    const code = getPlaidErrorCode(error);
    await prisma.plaidItem.updateMany({
      where: stillConnected,
      data: {
        status: PlaidItemStatus.ERROR,
        errorCode: code,
        errorMessage: errorMessage(error),
      },
    });

    const updatedRun = await prisma.syncRun.update({
      where: { id: run.id },
      data: {
        status: SyncRunStatus.ERROR,
        completedAt: new Date(),
        addedCount,
        modifiedCount,
        removedCount,
        accountsCount,
        errorCode: code,
        errorMessage: errorMessage(error),
        plaidRequestId: getPlaidRequestId(error),
      },
    });
    logger.error(
      {
        duration: elapsedMs(startedAt),
        itemId: item.id,
        status: updatedRun.status,
        errorCode: code,
        error: safeError(error),
        providerRequestId: getPlaidRequestId(error),
      },
      "plaid sync failed"
    );
    return updatedRun;
  }
}

function shouldRefreshBalance(input: {
  tenantKind: TenantKind;
  lastBalanceRefreshAt?: Date | null;
}) {
  if (getPlaidEnv() === "sandbox" || input.tenantKind === TenantKind.DEMO) return true;
  if (!input.lastBalanceRefreshAt) return true;
  return Date.now() - input.lastBalanceRefreshAt.getTime() > 23 * 60 * 60 * 1000;
}

async function recoverStuckSyncRuns() {
  await recoverStuckSyncEntities({
    runDelegate: prisma.syncRun,
    entityDelegate: prisma.plaidItem,
    entityStuckStatus: PlaidItemStatus.SYNCING,
    entityResetStatus: PlaidItemStatus.ERROR,
    entityResetMessage: "PlaidItem was stuck in SYNCING state and was reset by the watchdog.",
  });
}

async function syncAllPlaidItemsForTenant(tenantId: string, source: SyncSource) {
  const items = await prisma.plaidItem.findMany({
    where: { tenantId, status: { not: PlaidItemStatus.DISCONNECTED } },
    include: { tenant: true },
    orderBy: { createdAt: "asc" },
  });

  const results = [];
  for (const item of items) {
    // One broken bank link must not stop the ones after it.
    try {
      results.push(await syncOneScheduledItem(item, source));
    } catch (error) {
      // Its owner may have deleted it a moment ago, which isn't a failure.
      if (!(await prisma.plaidItem.count({ where: { id: item.id } }))) {
        logger.info({ itemId: item.id }, "bank was removed while it synced");
        continue;
      }
      logger.error({ itemId: item.id, error: safeError(error) }, "plaid item skipped after error");
      results.push({
        id: null,
        source,
        itemId: item.id,
        status: SyncRunStatus.ERROR,
        addedCount: 0,
        modifiedCount: 0,
        removedCount: 0,
        errorCode: getPlaidErrorCode(error) ?? null,
        errorMessage: errorMessage(error),
      });
    }
  }
  return results;
}

async function syncOneScheduledItem(item: PlaidItemWithTenant, source: SyncSource) {
  const syncRun = await syncPlaidItem(item.id, source);
  // A failed sync has already recorded why; asking for balances would fail the same way.
  if (syncRun.status === SyncRunStatus.ERROR) return syncRun;

  if (
    shouldRefreshBalance({
      tenantKind: item.tenant.kind,
      lastBalanceRefreshAt: item.lastBalanceRefreshAt,
    })
  ) {
    await refreshBalancesForItem(item.id);
  }
  // Recurring streams: cost-gated to ~once/day per item (and behind a kill-switch).
  // Non-fatal — fetchAndStoreRecurring never throws.
  if (
    isPlaidRecurringEnabled() &&
    shouldFetchRecurring({
      tenantKind: item.tenant.kind,
      lastRecurringFetchAt: item.lastRecurringFetchAt,
    })
  ) {
    await fetchAndStoreRecurring(item.id);
  }
  return syncRun;
}

export async function syncAllPlaidItems(source: SyncSource = SyncSource.SCHEDULED) {
  await recoverStuckSyncRuns();

  const tenants = await prisma.tenant.findMany({ select: { id: true } });
  const results = [];
  for (const tenant of tenants) {
    results.push(...(await syncAllPlaidItemsForTenant(tenant.id, source)));
  }
  return results;
}
