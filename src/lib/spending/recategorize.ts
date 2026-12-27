import { Prisma } from "@prisma/client";

import { classifyTransaction } from "@/lib/cycles/classify";
import { loadClassifyContext } from "@/lib/cycles/context";
import { recomputeCycleTotals } from "@/lib/cycles/recomputeTotals";
import { TX_SOURCE_MANUAL_SWEEP } from "@/lib/cycles/types";
import { prisma } from "@/lib/prisma";

import { bankCategoryOptions, checkCategoryName, isBankCategory } from "./category";
import {
  bankCategoryOf,
  chooseCategory,
  choiceDirection,
  findRule,
  isRefund,
  merchantKey,
  ruleApplies,
} from "./choices";

const SORTED_FIELDS = {
  id: true,
  name: true,
  merchantName: true,
  amount: true,
  categoryPrimary: true,
  categoryDetailed: true,
  categorySource: true,
  bankCategoryPrimary: true,
  bankCategoryDetailed: true,
  txnType: true,
  cycleId: true,
} satisfies Prisma.PlaidTransactionSelect;

/** Postgres takes a limited number of values per query. */
const UPDATE_AT_ONCE = 5000;

/** Everything a category can be changed on: not the savings moves people note themselves. */
const changeable = (tenantId: string) =>
  ({
    tenantId,
    removed: false,
    source: { not: TX_SOURCE_MANUAL_SWEEP },
  }) satisfies Prisma.PlaidTransactionWhereInput;

export const loadCategoryRules = (tenantId: string) =>
  prisma.categoryRule.findMany({ where: { tenantId }, orderBy: { label: "asc" } });

const facts = (tx: Prisma.PlaidTransactionGetPayload<{ select: typeof SORTED_FIELDS }>) => ({
  merchant: merchantKey(tx),
  amount: Number(tx.amount),
  bank: bankCategoryOf(tx),
});

/**
 * Works out every transaction's category again, and saves the ones that changed. `picks` are
 * new choices for single transactions; null means "no choice of its own any more".
 */
export async function sortAgain(
  tenantId: string,
  picks = new Map<string, { category: string | null } | null>()
): Promise<number> {
  const [rows, rules, context] = await Promise.all([
    prisma.plaidTransaction.findMany({ where: changeable(tenantId), select: SORTED_FIELDS }),
    loadCategoryRules(tenantId),
    loadClassifyContext(tenantId),
  ]);

  type Change = {
    ids: string[];
    from: string;
    data: Prisma.PlaidTransactionUpdateManyMutationInput;
  };
  const changes = new Map<string, Change>();
  const cycleIds = new Set<string>();
  let changed = 0;

  for (const row of rows) {
    const tx = facts(row);
    const picked = picks.get(row.id);
    const own =
      picked !== undefined
        ? picked
        : row.categorySource === "user"
          ? { category: row.categoryPrimary }
          : null;
    const category = chooseCategory(tx.bank, own, findRule(rules, tx));
    const same = (Object.keys(category) as (keyof typeof category)[]).every(
      (key) => category[key] === row[key]
    );
    if (same) continue;

    const { txnType } = classifyTransaction({ ...row, ...category }, context);
    const data = { ...category, txnType };
    const key = JSON.stringify([row.categorySource, data]);
    const change: Change = changes.get(key) ?? { ids: [], from: row.categorySource, data };
    change.ids.push(row.id);
    changes.set(key, change);
    if (row.cycleId) cycleIds.add(row.cycleId);
    changed += 1;
  }

  for (const { ids, from, data } of changes.values()) {
    for (let start = 0; start < ids.length; start += UPDATE_AT_ONCE) {
      // `from`: if someone picked a category for one of these just now, theirs stands.
      await prisma.plaidTransaction.updateMany({
        where: { id: { in: ids.slice(start, start + UPDATE_AT_ONCE) }, categorySource: from },
        data,
      });
    }
  }
  await recomputeCycleTotals(tenantId, [...cycleIds]);
  return changed;
}

export type CategoryChange = { category: string | null; everywhere: boolean };

/**
 * Puts a transaction in a category, or with `category: null` back in the bank's. With
 * `everywhere`, so does the rest of what's from that merchant, now and later. Transactions
 * that had a category picked for them alone keep it.
 */
export async function changeCategory(tenantId: string, id: string, change: CategoryChange) {
  const [row, rules] = await Promise.all([
    prisma.plaidTransaction.findFirst({
      where: { ...changeable(tenantId), id },
      select: SORTED_FIELDS,
    }),
    loadCategoryRules(tenantId),
  ]);
  if (!row) return { problem: "That transaction isn't there any more.", status: 404 };

  const tx = facts(row);
  const moneyIn = tx.amount < 0;
  const { category, everywhere } = change;
  if (category !== null && !(await canUse(tenantId, category, moneyIn))) {
    return { problem: "Pick a category from the list.", status: 400 };
  }

  const rule = findRule(rules, tx);
  if (!everywhere || !tx.merchant) {
    const target = category ?? tx.bank.primary;
    // Without a rule in the way, the bank's own category needs no choice.
    const own = target === tx.bank.primary && !rule ? null : { category: target };
    return { changed: await sortAgain(tenantId, new Map([[id, own]])) };
  }

  if (category !== null) {
    const direction = choiceDirection(moneyIn, isRefund(tx.amount, tx.bank), category);
    const key = { tenantId, merchant: tx.merchant, direction };
    await prisma.categoryRule.upsert({
      where: { tenantId_merchant_direction: key },
      create: { ...key, label: row.merchantName || tx.merchant, category },
      update: { category },
    });
  } else if (rule) {
    await prisma.categoryRule.deleteMany({ where: { id: rule.id } });
  }
  return { changed: await sortAgain(tenantId, new Map([[id, null]])) };
}

/** How many other transactions a choice for the whole merchant would reach, either way. */
export async function countMerchant(tenantId: string, id: string) {
  const rows = await prisma.plaidTransaction.findMany({
    where: changeable(tenantId),
    select: SORTED_FIELDS,
  });
  const row = rows.find((candidate) => candidate.id === id);
  if (!row) return null;
  const { merchant } = facts(row);
  const others = rows.filter((other) => other.id !== id && other.categorySource !== "user");
  const count = (direction: string) =>
    others.filter((other) => ruleApplies({ merchant, direction }, facts(other))).length;
  return { merchant: row.merchantName || merchant || null, out: count("out"), in: count("in") };
}

async function canUse(tenantId: string, category: string, moneyIn: boolean) {
  if (isBankCategory(category)) {
    const { spending, notSpending } = bankCategoryOptions(moneyIn);
    return [...spending, ...notSpending].some((option) => option.value === category);
  }
  return (await prisma.customCategory.count({ where: { tenantId, name: category } })) > 0;
}

// ─── Someone's own categories ───────────────────────────────────────────────

export const listCategories = (tenantId: string) =>
  prisma.customCategory.findMany({
    where: { tenantId },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });

async function freeName(tenantId: string, input: string, exceptId?: string) {
  const checked = checkCategoryName(input);
  if ("problem" in checked) return checked;
  const taken = await prisma.customCategory.findFirst({
    where: {
      tenantId,
      name: { equals: checked.name, mode: "insensitive" },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
  });
  return taken ? { problem: `You already have “${taken.name}”.` } : checked;
}

export async function createCategory(tenantId: string, input: string) {
  const checked = await freeName(tenantId, input);
  if ("problem" in checked) return checked;
  return prisma.customCategory.create({
    data: { tenantId, name: checked.name },
    select: { id: true, name: true },
  });
}

export async function renameCategory(tenantId: string, id: string, input: string) {
  const category = await prisma.customCategory.findFirst({ where: { id, tenantId } });
  if (!category) return null;
  const checked = await freeName(tenantId, input, id);
  if ("problem" in checked) return checked;
  const { name } = checked;
  await prisma.$transaction([
    prisma.customCategory.update({ where: { id }, data: { name } }),
    prisma.categoryRule.updateMany({
      where: { tenantId, category: category.name },
      data: { category: name },
    }),
    prisma.budget.updateMany({
      where: { tenantId, categoryPrimary: category.name },
      data: { categoryPrimary: name },
    }),
    prisma.plaidTransaction.updateMany({
      where: { tenantId, categoryPrimary: category.name, categorySource: { not: "bank" } },
      data: { categoryPrimary: name },
    }),
  ]);
  return { id, name };
}

/** Its transactions go back to where they'd be without it, and its monthly limit goes too. */
export async function deleteCategory(tenantId: string, id: string) {
  const category = await prisma.customCategory.findFirst({ where: { id, tenantId } });
  if (!category) return false;
  const { name } = category;
  const picked = await prisma.plaidTransaction.findMany({
    where: { ...changeable(tenantId), categoryPrimary: name, categorySource: "user" },
    select: { id: true },
  });
  await prisma.$transaction([
    prisma.categoryRule.deleteMany({ where: { tenantId, category: name } }),
    prisma.budget.deleteMany({ where: { tenantId, categoryPrimary: name } }),
    prisma.customCategory.delete({ where: { id } }),
  ]);
  await sortAgain(tenantId, new Map(picked.map((tx) => [tx.id, null])));
  return true;
}

export async function deleteCategoryRule(tenantId: string, id: string) {
  const { count } = await prisma.categoryRule.deleteMany({ where: { id, tenantId } });
  if (count > 0) await sortAgain(tenantId);
  return count > 0;
}
