import type { Prisma } from "@prisma/client";

export type SpendingBucket =
  | "spending"
  | "income"
  | "transfer"
  | "savings"
  | "settlement"
  | "ignore";

export type ClassifiableTxn = {
  amount: Prisma.Decimal | number;
  txnType: string;
  categoryPrimary: string | null;
  categoryDetailed: string | null;
  removed: boolean;
  supersededById: string | null;
};

const TRANSFER_PRIMARIES = new Set(["TRANSFER_IN", "TRANSFER_OUT"]);

const SETTLEMENT_DETAILED = new Set([
  "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT",
  "TRANSFER_OUT_ACCOUNT_TRANSFER",
  "TRANSFER_IN_ACCOUNT_TRANSFER",
]);

const SAVINGS_DETAILED = new Set([
  "TRANSFER_OUT_SAVINGS",
  "TRANSFER_OUT_INVESTMENT_AND_RETIREMENT_FUNDS",
]);

export function categorizeForSpending(t: ClassifiableTxn): SpendingBucket {
  if (t.removed || t.supersededById) return "ignore";

  if (t.txnType === "income") return "income";
  if (t.txnType === "savings") return "savings";
  if (t.txnType === "settlement") return "settlement";
  if (t.txnType === "transfer") return "transfer";

  const p = t.categoryPrimary ?? "";
  const d = t.categoryDetailed ?? "";
  if (TRANSFER_PRIMARIES.has(p)) return "transfer";
  if (SETTLEMENT_DETAILED.has(d)) return "settlement";
  if (SAVINGS_DETAILED.has(d)) return "savings";
  if (p === "LOAN_PAYMENTS") return "settlement";
  if (p === "INCOME") return "income";

  return "spending";
}

export const isRealSpending = (t: ClassifiableTxn) => categorizeForSpending(t) === "spending";

export const isRealIncome = (t: ClassifiableTxn) => categorizeForSpending(t) === "income";

// ─── The same rules as Prisma filters ───────────────────────────────────────
// These must select exactly the rows `categorizeForSpending` puts in a bucket;
// otherwise the dashboard (which classifies in memory) and the pages that
// aggregate in SQL disagree about the same month. The integration tests check the
// two against each other.
//
// Null handling is explicit on purpose. In SQL, `NOT (category IN (…))` is NULL
// when the category is NULL, so a plain `NOT` filter silently drops every
// uncategorized transaction.

const EXPLICIT_TYPES = ["income", "savings", "settlement", "transfer"];

function nullOrNotIn(field: "categoryPrimary" | "categoryDetailed", values: string[]) {
  return { OR: [{ [field]: null }, { [field]: { notIn: values } }] };
}

/** Rows that count toward any total: live, and on an account the user tracks. */
const COUNTED = {
  removed: false,
  supersededById: null,
  account: { is: { tracked: true } },
} satisfies Prisma.PlaidTransactionWhereInput;

const BY_CATEGORY = { txnType: { notIn: EXPLICIT_TYPES } };

const BUCKET_CONDITIONS: Record<
  Exclude<SpendingBucket, "ignore">,
  Prisma.PlaidTransactionWhereInput
> = {
  spending: {
    ...BY_CATEGORY,
    AND: [
      nullOrNotIn("categoryPrimary", [...TRANSFER_PRIMARIES, "INCOME", "LOAN_PAYMENTS"]),
      nullOrNotIn("categoryDetailed", [...SETTLEMENT_DETAILED, ...SAVINGS_DETAILED]),
    ],
  },
  income: {
    OR: [
      { txnType: "income" },
      {
        ...BY_CATEGORY,
        categoryPrimary: "INCOME",
        AND: [nullOrNotIn("categoryDetailed", [...SETTLEMENT_DETAILED, ...SAVINGS_DETAILED])],
      },
    ],
  },
  transfer: {
    OR: [
      { txnType: "transfer" },
      { ...BY_CATEGORY, categoryPrimary: { in: [...TRANSFER_PRIMARIES] } },
    ],
  },
  settlement: {
    OR: [
      { txnType: "settlement" },
      {
        ...BY_CATEGORY,
        AND: [
          nullOrNotIn("categoryPrimary", [...TRANSFER_PRIMARIES]),
          {
            OR: [
              { categoryDetailed: { in: [...SETTLEMENT_DETAILED] } },
              {
                categoryPrimary: "LOAN_PAYMENTS",
                AND: [nullOrNotIn("categoryDetailed", [...SAVINGS_DETAILED])],
              },
            ],
          },
        ],
      },
    ],
  },
  savings: {
    OR: [
      { txnType: "savings" },
      {
        ...BY_CATEGORY,
        AND: [nullOrNotIn("categoryPrimary", [...TRANSFER_PRIMARIES])],
        categoryDetailed: { in: [...SAVINGS_DETAILED] },
      },
    ],
  },
};

export function isFilterableBucket(
  value: string | null | undefined
): value is Exclude<SpendingBucket, "ignore"> {
  return value != null && Object.hasOwn(BUCKET_CONDITIONS, value);
}

/** Prisma filter for one bucket, excluding removed and untracked rows. */
export function bucketWhere(
  bucket: Exclude<SpendingBucket, "ignore">
): Prisma.PlaidTransactionWhereInput {
  return { ...COUNTED, ...BUCKET_CONDITIONS[bucket] };
}

/**
 * Composable Prisma where-partial that narrows to "real spending".
 * Spread into any query: `{ ...SPENDING_FILTER, tenantId, cycleId }`.
 */
export const SPENDING_FILTER: Prisma.PlaidTransactionWhereInput = bucketWhere("spending");

/**
 * Composable Prisma where-partial that narrows to "real income". Refunds and
 * card-payment credits are negative amounts too, but they are not income.
 */
export const INCOME_FILTER: Prisma.PlaidTransactionWhereInput = bucketWhere("income");

export function spendingWhere(
  tenantId: string,
  gte: Date,
  lt: Date
): Prisma.PlaidTransactionWhereInput {
  return { ...SPENDING_FILTER, tenantId, date: { gte, lt } };
}

export function incomeWhere(
  tenantId: string,
  gte: Date,
  lt: Date
): Prisma.PlaidTransactionWhereInput {
  return { ...INCOME_FILTER, tenantId, date: { gte, lt } };
}
