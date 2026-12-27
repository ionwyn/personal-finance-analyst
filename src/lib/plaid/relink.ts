import type { Prisma } from "@prisma/client";
import type { AccountBase } from "plaid";

import { TX_SOURCE_PLAID, TX_SOURCE_PLAID_PREVIOUS } from "@/lib/cycles/types";
import { prisma } from "@/lib/prisma";
import { sortAgain } from "@/lib/spending/recategorize";

/**
 * Linking a bank again after it was disconnected. Plaid treats it as a new bank and sends
 * its history from the start, so without this everything would be counted twice.
 */

/** The disconnected bank this one replaces, if there is one. */
export async function findDisconnectedItem(tenantId: string, institutionId?: string | null) {
  if (!institutionId) return null;
  return prisma.plaidItem.findFirst({
    where: { tenantId, institutionId, status: "DISCONNECTED" },
    orderBy: { updatedAt: "desc" },
    select: { id: true },
  });
}

/** Gives the old accounts their new ids, so their history carries on. */
export async function adoptAccounts(itemId: string, accounts: AccountBase[]) {
  const previous = await prisma.plaidAccount.findMany({ where: { itemId } });
  // The last digits tell accounts apart. Some banks leave them out; the name has to do then.
  const key = (account: {
    type: string;
    subtype?: string | null;
    mask?: string | null;
    name: string;
  }) => `${account.type}|${account.subtype ?? ""}|${account.mask || account.name}`;
  const unmatched = [...accounts];

  await prisma.$transaction([
    prisma.plaidTransaction.updateMany({
      where: { itemId, source: TX_SOURCE_PLAID },
      data: { source: TX_SOURCE_PLAID_PREVIOUS },
    }),
    ...previous.map((account) => {
      const index = unmatched.findIndex((candidate) => key(candidate) === key(account));
      const [match] = index < 0 ? [] : unmatched.splice(index, 1);
      return prisma.plaidAccount.update({
        where: { id: account.id },
        // Not shared this time: out of the totals, because its balance is no longer kept up.
        data: match ? { plaidAccountId: match.account_id } : { tracked: false },
      });
    }),
  ]);
}

/**
 * Removes the old copy of every transaction the bank has now sent again. History can arrive
 * over several syncs, so this runs after each one. What the bank no longer sends stays.
 */
export async function dropReplacedTransactions(itemId: string) {
  const previous = { itemId, source: TX_SOURCE_PLAID_PREVIOUS };
  if (!(await prisma.plaidTransaction.findFirst({ where: previous, select: { id: true } }))) return;

  const sentAgain = await prisma.plaidTransaction.groupBy({
    by: ["accountId"],
    where: { itemId, source: TX_SOURCE_PLAID },
    _min: { date: true },
  });
  for (const { accountId, _min } of sentAgain) {
    if (!_min.date) continue;
    const replaced = { ...previous, accountId, date: { gte: _min.date } };
    await keepPickedCategories(replaced);
    await prisma.plaidTransaction.deleteMany({ where: replaced });
  }
}

/** Categories someone picked by hand move to the new copy: same account, day and amount. */
async function keepPickedCategories(replaced: Prisma.PlaidTransactionWhereInput) {
  const fields = {
    id: true,
    accountId: true,
    date: true,
    amount: true,
    originalAmount: true,
    name: true,
  } as const;
  const picked = await prisma.plaidTransaction.findMany({
    where: { ...replaced, categorySource: "user" },
    select: { ...fields, tenantId: true, categoryPrimary: true },
  });
  if (picked.length === 0) return;

  const picks = new Map<string, { category: string | null }>();
  for (const old of picked) {
    const copies = await prisma.plaidTransaction.findMany({
      where: {
        accountId: old.accountId,
        date: old.date,
        // The rate may have been filled in since, so another currency is compared as it was.
        ...(old.originalAmount ? { originalAmount: old.originalAmount } : { amount: old.amount }),
        source: TX_SOURCE_PLAID,
        removed: false,
        id: { notIn: [...picks.keys()] },
      },
      select: fields,
    });
    const copy = copies.find((candidate) => candidate.name === old.name) ?? copies[0];
    if (copy) picks.set(copy.id, { category: old.categoryPrimary });
  }
  await sortAgain(picked[0].tenantId, picks);
}
