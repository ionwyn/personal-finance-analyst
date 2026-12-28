// Runs only when TEST_DATABASE_URL points at a disposable, migrated database:
//   TEST_DATABASE_URL=postgresql://… npm test
// It creates its own tenant and deletes it afterwards.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  return url;
});

import {
  getSpentPerDay,
  getTransactionFilterOptions,
  getTransactionsForTenant,
  TRANSACTIONS_PAGE_SIZE,
} from "@/lib/analytics";
import { prisma } from "@/lib/prisma";
import {
  bucketWhere,
  categorizeForSpending,
  type SpendingBucket,
  spendingWhere,
} from "@/lib/spending/classify";

const BUCKETS = ["spending", "income", "transfer", "settlement", "savings"] as const;
const TXN_TYPES = ["expense", "income", "savings", "settlement", "transfer"];
const CATEGORIES: [string | null, string | null][] = [
  [null, null],
  [null, "TRANSFER_OUT_SAVINGS"],
  ["FOOD_AND_DRINK", null],
  ["FOOD_AND_DRINK", "FOOD_AND_DRINK_RESTAURANT"],
  ["INCOME", null],
  ["INCOME", "INCOME_WAGES"],
  ["TRANSFER_IN", null],
  ["TRANSFER_OUT", "TRANSFER_OUT_SAVINGS"],
  ["TRANSFER_OUT", "TRANSFER_OUT_ACCOUNT_TRANSFER"],
  ["LOAN_PAYMENTS", null],
  ["LOAN_PAYMENTS", "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT"],
  ["LOAN_PAYMENTS", "TRANSFER_OUT_SAVINGS"],
  ["GENERAL_MERCHANDISE", "TRANSFER_IN_ACCOUNT_TRANSFER"],
];

describe.skipIf(!databaseUrl)("totals against a real database", () => {
  const slug = `it-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let tenantId = "";
  let trackedId = "";

  beforeAll(async () => {
    const tenant = await prisma.tenant.create({ data: { slug, name: slug, kind: "DEMO" } });
    tenantId = tenant.id;
    const item = await prisma.plaidItem.create({
      data: { tenantId, plaidItemId: `${slug}-item`, accessTokenEncrypted: "test" },
    });
    const account = (name: string, tracked: boolean) =>
      prisma.plaidAccount.create({
        data: {
          tenantId,
          itemId: item.id,
          plaidAccountId: `${slug}-${name}`,
          name,
          type: "depository",
          tracked,
        },
      });
    const tracked = await account("Tracked", true);
    const untracked = await account("Untracked", false);
    trackedId = tracked.id;

    let n = 0;
    const row = (accountId: string, over: Record<string, unknown> = {}) => ({
      tenantId,
      itemId: item.id,
      accountId,
      plaidTransactionId: `${slug}-${(n += 1)}`,
      name: `Row ${n}`,
      amount: 10,
      date: new Date("2026-12-01T00:00:00Z"),
      raw: {},
      ...over,
    });

    await prisma.plaidTransaction.createMany({
      data: [
        ...TXN_TYPES.flatMap((txnType) =>
          CATEGORIES.map(([categoryPrimary, categoryDetailed]) =>
            row(tracked.id, { txnType, categoryPrimary, categoryDetailed })
          )
        ),
        row(tracked.id, { removed: true }),
        row(untracked.id, { amount: 999 }),
        // More than one page, older than everything else, with one needle at the very end.
        ...Array.from({ length: TRANSACTIONS_PAGE_SIZE + 50 }, () =>
          row(tracked.id, { date: new Date("2026-03-01T00:00:00Z"), amount: 1 })
        ),
        row(tracked.id, { date: new Date("2026-02-01T00:00:00Z"), amount: 750, name: "Needle" }),
        row(tracked.id, { date: new Date("2026-02-01T00:00:00Z"), amount: -750, name: "Refund" }),
      ] as never,
    });
  });

  afterAll(async () => {
    if (tenantId) await prisma.tenant.delete({ where: { id: tenantId } });
    await prisma.$disconnect();
  });

  it("selects the same rows in SQL as the in-memory rules for every bucket", async () => {
    const all = await prisma.plaidTransaction.findMany({
      where: { tenantId, accountId: trackedId },
    });
    const ids = (rows: { id: string }[]) => rows.map((r) => r.id).sort();
    for (const bucket of BUCKETS) {
      const inSql = await prisma.plaidTransaction.findMany({
        where: { tenantId, ...bucketWhere(bucket) },
        select: { id: true },
      });
      const inMemory = all.filter((t) => categorizeForSpending(t) === (bucket as SpendingBucket));
      expect(ids(inSql), bucket).toEqual(ids(inMemory));
      expect(inSql.length, bucket).toBeGreaterThan(0);
    }
  });

  it("counts uncategorized spending dated the 1st in that month", async () => {
    const rows = await prisma.plaidTransaction.findMany({
      where: {
        ...spendingWhere(
          tenantId,
          new Date("2026-12-01T00:00:00Z"),
          new Date("2027-01-01T00:00:00Z")
        ),
        categoryPrimary: null,
        categoryDetailed: null,
      },
    });
    expect(rows).toHaveLength(1);
  });

  it("offers every category the other filters match, whichever one is picked", async () => {
    const day = { from: "2026-12-01", to: "2026-12-01" };
    const all = await getTransactionFilterOptions({ tenantSlug: slug, ...day });
    expect(all.categories).toEqual([
      "FOOD_AND_DRINK",
      "GENERAL_MERCHANDISE",
      "INCOME",
      "LOAN_PAYMENTS",
      "TRANSFER_IN",
      "TRANSFER_OUT",
      "Uncategorized",
    ]);
    expect(all.accounts).toEqual(["Tracked"]);
    expect(
      await getTransactionFilterOptions({
        tenantSlug: slug,
        ...day,
        category: "INCOME",
        account: "Tracked",
      })
    ).toEqual(all);
    // The other filters still narrow it down, and what's picked is always there to undo.
    const narrowed = { tenantSlug: slug, from: "2026-02-01", to: "2026-02-28", category: "INCOME" };
    expect((await getTransactionFilterOptions(narrowed)).categories).toEqual([
      "INCOME",
      "Uncategorized",
    ]);
  });

  it("finds a match that is older than the first page, whichever way money moved", async () => {
    const result = await getTransactionsForTenant({
      tenantSlug: slug,
      amountMin: "700",
      amountMax: "800",
    });
    expect(result.rows.map((r) => r.name).sort()).toEqual(["Needle", "Refund"]);
    expect(result.total).toBe(2);
    expect(result.sumAmount).toBe(0);
  });

  it("pages through every row exactly once and keeps totals for the whole set", async () => {
    const first = await getTransactionsForTenant({ tenantSlug: slug });
    expect(first.pageCount).toBe(2);
    expect(first.rows).toHaveLength(TRANSACTIONS_PAGE_SIZE);
    const second = await getTransactionsForTenant({ tenantSlug: slug, page: 2 });
    expect(new Set([...first.rows, ...second.rows].map((r) => r.id)).size).toBe(first.total);
    expect(second.spend).toBe(first.spend);

    const beyond = await getTransactionsForTenant({ tenantSlug: slug, page: 99 });
    expect(beyond.page).toBe(2);
  });

  it("adds up each day to the same spending as the total for all days", async () => {
    const [perDay, { spend }] = await Promise.all([
      getSpentPerDay({ tenantSlug: slug }),
      getTransactionsForTenant({ tenantSlug: slug }),
    ]);
    expect([...perDay.keys()].sort()).toEqual(["2026-02-01", "2026-03-01", "2026-12-01"]);
    expect([...perDay.values()].reduce((sum, day) => sum + day, 0)).toBeCloseTo(spend);
    expect(perDay.get("2026-03-01")).toBe(TRANSACTIONS_PAGE_SIZE + 50);

    const december = await getSpentPerDay({ tenantSlug: slug, from: "2026-12-01" });
    expect([...december]).toEqual([["2026-12-01", perDay.get("2026-12-01")]]);
  });

  it("returns nothing for an unknown bucket instead of everything", async () => {
    expect((await getTransactionsForTenant({ tenantSlug: slug, bucket: "nonsense" })).total).toBe(
      0
    );
  });
});
