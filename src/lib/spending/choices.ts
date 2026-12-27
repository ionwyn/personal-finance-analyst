import type { TxnType } from "@/lib/cycles/types";
import { normalizeMerchant } from "@/lib/cycles/utils";

import { isSpendingCategory } from "./category";

/**
 * Which category a transaction goes in: the one picked for it, else the one picked for its
 * merchant, else the bank's. Nothing here reads or writes the database.
 */
export type CategorySource = "bank" | "user" | "rule";
export type Direction = "in" | "out";
export type Rule = { id: string; merchant: string; direction: string; category: string };

type Categorized = {
  categoryPrimary: string | null;
  categoryDetailed: string | null;
  categorySource: string;
  bankCategoryPrimary: string | null;
  bankCategoryDetailed: string | null;
};
export type BankCategory = { primary: string | null; detailed: string | null };

export function bankCategoryOf(tx: Categorized): BankCategory {
  return tx.categorySource === "bank"
    ? { primary: tx.categoryPrimary, detailed: tx.categoryDetailed }
    : { primary: tx.bankCategoryPrimary, detailed: tx.bankCategoryDetailed };
}

export const merchantKey = (tx: { merchantName: string | null; name: string }) =>
  normalizeMerchant(tx.merchantName || tx.name);

/** Money back from a shop: the bank files it with the shop's purchases. */
export const isRefund = (amount: number, bank: BankCategory) =>
  amount < 0 && bank.primary !== null && isSpendingCategory(bank.primary);

/**
 * Whether a choice for a whole merchant is about what they paid there or what they got from
 * there. A refund goes along with the purchases, unless it's said to be income.
 */
export function choiceDirection(moneyIn: boolean, refund: boolean, category: string): Direction {
  return moneyIn && !(refund && isSpendingCategory(category)) ? "in" : "out";
}

type Facts = { merchant: string; amount: number; bank: BankCategory };

export function ruleApplies(rule: Pick<Rule, "merchant" | "direction">, tx: Facts): boolean {
  if (!tx.merchant || rule.merchant !== tx.merchant) return false;
  return tx.amount < 0
    ? rule.direction === "in" || isRefund(tx.amount, tx.bank)
    : rule.direction === "out";
}

export function findRule<R extends Rule>(rules: R[], tx: Facts): R | undefined {
  const matching = rules.filter((rule) => ruleApplies(rule, tx));
  // A refund can have both. The one that's about money coming in is the closer match.
  return matching.find((rule) => rule.direction === "in") ?? matching[0];
}

/** The columns to save. `own` is what was picked for this transaction alone. */
export function chooseCategory(
  bank: BankCategory,
  own: { category: string | null } | null,
  rule: Pick<Rule, "category"> | undefined
): Categorized {
  const picked = own ?? rule;
  if (!picked) {
    return {
      categoryPrimary: bank.primary,
      categoryDetailed: bank.detailed,
      categorySource: "bank",
      bankCategoryPrimary: null,
      bankCategoryDetailed: null,
    };
  }
  return {
    categoryPrimary: picked.category,
    // The detail belongs to the bank's category, so it only stays with that one.
    categoryDetailed: picked.category === bank.primary ? bank.detailed : null,
    categorySource: own ? "user" : "rule",
    bankCategoryPrimary: bank.primary,
    bankCategoryDetailed: bank.detailed,
  };
}

const TXN_TYPES: Record<string, TxnType> = {
  INCOME: "income",
  LOAN_PAYMENTS: "settlement",
  TRANSFER_IN: "transfer",
  TRANSFER_OUT: "transfer",
};

/** Someone who picks a category has also said what kind of transaction it is. */
export const txnTypeForChoice = (category: string | null): TxnType =>
  TXN_TYPES[category ?? ""] ?? "expense";
