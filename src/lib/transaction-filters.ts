import type { Prisma } from "@prisma/client";

import { bankCategoriesNamed, UNCATEGORIZED } from "@/lib/spending/category";

/**
 * Filters that the Transactions page, its export, the search and the assistant have in common,
 * so the same words find the same rows everywhere.
 */

/** In SQL, `%` and `_` stand for anything. People who type them mean the characters. */
const literally = (text: string) => text.replace(/[\\%_]/g, "\\$&");

/** A name or merchant with these words in it. */
export function namedLike(text: string): Prisma.PlaidTransactionWhereInput[] {
  const contains = { contains: literally(text), mode: "insensitive" } as const;
  return [{ name: contains }, { merchantName: contains }];
}

/** Whatever someone can see in a row: its name, its category as it's shown, its account. */
export function matchesText(text: string): Prisma.PlaidTransactionWhereInput {
  const contains = { contains: literally(text), mode: "insensitive" } as const;
  return {
    OR: [
      ...namedLike(text),
      // Someone's own category is stored as its name, and the bank's as a code.
      { categoryPrimary: contains },
      { categoryPrimary: { in: bankCategoriesNamed(text) } },
      ...(UNCATEGORIZED.toLowerCase() === text.trim().toLowerCase()
        ? [{ categoryPrimary: null }]
        : []),
      { account: { is: { name: contains } } },
    ],
  };
}

/** A savings move noted by hand is left out once the bank's own row for it is here. */
export const NOT_REPLACED = { supersededById: null } satisfies Prisma.PlaidTransactionWhereInput;

/** A day as YYYY-MM-DD, or nothing when an address holds something else. */
export function validDay(value: string | undefined): string | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const time = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value
    ? undefined
    : value;
}

/** From the first day up to and including the last. Either can be left out. */
export function betweenDays(from?: string, to?: string): Prisma.PlaidTransactionWhereInput {
  const [first, last] = [validDay(from), validDay(to)];
  if (!first && !last) return {};
  return {
    date: {
      gte: first && new Date(`${first}T00:00:00.000Z`),
      lte: last && new Date(`${last}T23:59:59.999Z`),
    },
  };
}
