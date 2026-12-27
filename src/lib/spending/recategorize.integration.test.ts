// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  process.env.TOKEN_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef";
  process.env.PLAID_ENV = "production";
  return url;
});

const plaid = vi.hoisted(() => ({
  accountsGet: vi.fn(),
  transactionsSync: vi.fn(),
}));
vi.mock("@/lib/plaid/client", () => ({ getPlaidClient: () => plaid, removePlaidItem: vi.fn() }));
vi.mock("@/lib/plaid/institution", () => ({ fetchAndCacheInstitutionLogo: vi.fn() }));

import { getTransactionsForTenant } from "@/lib/analytics";
import { resolveCategory } from "@/lib/assistant/query";
import { getBudgetGoalData } from "@/lib/budgets/getBudgetGoalData";
import { alignPayCycles } from "@/lib/cycles/generate";
import { reclassifyTenant } from "@/lib/cycles/reclassify";
import { dropReplacedTransactions } from "@/lib/plaid/relink";
import { syncPlaidItem } from "@/lib/plaid/sync";
import { prisma } from "@/lib/prisma";
import { encryptToken } from "@/lib/security/token-crypto";
import { bucketWhere, categorizeForSpending } from "@/lib/spending/classify";
import {
  changeCategory,
  countMerchant,
  createCategory,
  deleteCategory,
  deleteCategoryRule,
  renameCategory,
} from "@/lib/spending/recategorize";

type Tx = {
  id: string;
  amount?: number;
  name?: string;
  primary?: string | null;
  pendingOf?: string;
  pending?: boolean;
};

describe.skipIf(!databaseUrl)("changing categories against a real database", () => {
  let tenantId: string;
  let run: string;
  let itemId: string;

  const plaidTx = ({
    id,
    amount = 20,
    name = "Metro 1234",
    primary = "FOOD_AND_DRINK",
    pendingOf,
    pending = false,
  }: Tx) => ({
    transaction_id: `${run}-${id}`,
    account_id: run,
    name,
    amount,
    date: "2026-12-10",
    pending,
    pending_transaction_id: pendingOf ? `${run}-${pendingOf}` : null,
    payment_channel: "in store",
    personal_finance_category: primary && { primary, detailed: `${primary}_OTHER` },
  });
  /** A sync in which the bank sends these. */
  async function sync(added: Tx[], modified: Tx[] = [], removed: string[] = []) {
    plaid.transactionsSync.mockResolvedValue({
      data: {
        added: added.map(plaidTx),
        modified: modified.map(plaidTx),
        removed: removed.map((id) => ({ transaction_id: `${run}-${id}` })),
        next_cursor: "next",
        has_more: false,
        request_id: "r",
      },
    });
    const result = await syncPlaidItem(itemId, "MANUAL");
    expect(result).toMatchObject({ status: "SUCCESS", errorMessage: null });
  }
  const row = (id: string) =>
    prisma.plaidTransaction.findUniqueOrThrow({ where: { plaidTransactionId: `${run}-${id}` } });
  const categories = async (...ids: string[]) =>
    Promise.all(ids.map(async (id) => (await row(id)).categoryPrimary));
  const change = async (id: string, category: string | null, everywhere = false) =>
    changeCategory(tenantId, (await row(id)).id, { category, everywhere });

  beforeEach(async () => {
    run = `cat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    tenantId = (await prisma.tenant.create({ data: { slug: run, name: run, kind: "PERSONAL" } }))
      .id;
    itemId = (
      await prisma.plaidItem.create({
        data: { tenantId, plaidItemId: run, accessTokenEncrypted: encryptToken("token") },
      })
    ).id;
    plaid.accountsGet.mockResolvedValue({
      data: {
        accounts: [
          {
            account_id: run,
            name: "Chequing",
            type: "depository",
            subtype: "checking",
            mask: "1",
            balances: {},
          },
        ],
      },
    });
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await prisma.tenant.delete({ where: { id: tenantId } });
  });
  afterAll(() => prisma.$disconnect());

  it("changes one transaction, and later syncs leave it alone", async () => {
    await sync([{ id: "a" }, { id: "b" }]);
    await createCategory(tenantId, "Kids");
    expect(await change("a", "Kids")).toEqual({ changed: 1 });
    expect(await categories("a", "b")).toEqual(["Kids", "FOOD_AND_DRINK"]);

    // The bank has another think about it. That's remembered, but it doesn't win.
    await sync(
      [],
      [
        { id: "a", primary: "GENERAL_MERCHANDISE" },
        { id: "b", primary: "TRAVEL" },
      ]
    );
    expect(await categories("a", "b")).toEqual(["Kids", "TRAVEL"]);
    await reclassifyTenant(tenantId);
    expect(await categories("a")).toEqual(["Kids"]);

    await change("a", null);
    expect(await row("a")).toMatchObject({
      categoryPrimary: "GENERAL_MERCHANDISE",
      categoryDetailed: "GENERAL_MERCHANDISE_OTHER",
      categorySource: "bank",
      bankCategoryPrimary: null,
    });
  });

  it("keeps the choice when a pending transaction is posted under a new id", async () => {
    await sync([{ id: "pending", pending: true }]);
    await change("pending", "TRAVEL");
    await sync([{ id: "posted", pendingOf: "pending" }], [], ["pending"]);
    expect(await row("posted")).toMatchObject({
      categoryPrimary: "TRAVEL",
      categorySource: "user",
    });
  });

  it("sorts a whole merchant, past and future, except what was picked one by one", async () => {
    await sync([
      { id: "a" },
      { id: "b", name: "METRO 77" },
      { id: "refund", amount: -5 },
      { id: "picked" },
      { id: "other", name: "Metropolis" },
      { id: "in", amount: -50, primary: "TRANSFER_IN" },
    ]);
    await change("picked", "TRAVEL");
    expect(await countMerchant(tenantId, (await row("a")).id)).toEqual({
      merchant: "METRO",
      out: 2,
      in: 2,
    });
    await createCategory(tenantId, "Kids");
    await change("a", "Kids", true);
    await sync([{ id: "new" }]);
    expect(await categories("a", "b", "refund", "new")).toEqual(["Kids", "Kids", "Kids", "Kids"]);
    expect(await categories("picked", "other", "in")).toEqual([
      "TRAVEL",
      "FOOD_AND_DRINK",
      "TRANSFER_IN",
    ]);

    // Back to the bank's for just one of them, then for the merchant.
    await change("b", null);
    expect(await categories("a", "b")).toEqual(["Kids", "FOOD_AND_DRINK"]);
    await change("a", null, true);
    expect(await categories("a", "b", "refund", "new", "picked")).toEqual([
      "FOOD_AND_DRINK",
      "FOOD_AND_DRINK",
      "FOOD_AND_DRINK",
      "FOOD_AND_DRINK",
      "TRAVEL",
    ]);
    expect(await prisma.categoryRule.count({ where: { tenantId } })).toBe(0);
  });

  it("moves money between spending, income and neither, and into the pay cycle", async () => {
    await alignPayCycles(tenantId);
    await sync([
      { id: "rent", amount: 900, name: "E-TRANSFER LANDLORD", primary: "TRANSFER_OUT" },
      { id: "pay", amount: -1500, name: "ACME", primary: "TRANSFER_IN" },
      { id: "shop", amount: 40 },
    ]);
    const totals = async () => {
      const { income, spend } = await getTransactionsForTenant({ tenantSlug: run });
      return { income, spend };
    };
    expect(await totals()).toEqual({ income: 0, spend: 40 });
    await change("rent", "RENT_AND_UTILITIES", true);
    await change("pay", "INCOME", true);
    expect(await totals()).toEqual({ income: 1500, spend: 940 });
    // Changing a rule in Settings sorts everything again, by words on the statement.
    await reclassifyTenant(tenantId);
    const { cycleId } = await row("pay");
    const cycle = await prisma.payCycle.findUniqueOrThrow({ where: { id: cycleId! } });
    expect(Number(cycle.incomeReceived)).toBe(1500);
    await change("shop", "TRANSFER_OUT");
    expect(await totals()).toEqual({ income: 1500, spend: 900 });

    // The rules in SQL and in memory still agree.
    const rows = await prisma.plaidTransaction.findMany({ where: { tenantId } });
    for (const bucket of ["spending", "income", "transfer", "settlement", "savings"] as const) {
      const found = await prisma.plaidTransaction.count({
        where: { ...bucketWhere(bucket), tenantId },
      });
      expect(found, bucket).toBe(rows.filter((r) => categorizeForSpending(r) === bucket).length);
    }
  });

  it("refuses categories that don't exist or don't fit, and other people's transactions", async () => {
    await sync([{ id: "a" }]);
    expect(await change("a", "Nope")).toMatchObject({ status: 400 });
    expect(await change("a", "INCOME")).toMatchObject({ status: 400 });
    const { id } = await row("a");
    expect(
      await changeCategory("someone-else", id, { category: "TRAVEL", everywhere: true })
    ).toMatchObject({
      status: 404,
    });
    expect(await countMerchant("someone-else", id)).toBeNull();
    expect(await categories("a")).toEqual(["FOOD_AND_DRINK"]);
  });

  it("renames a category everywhere, and puts things back when it's deleted", async () => {
    await sync([{ id: "a" }, { id: "b", name: "Toys" }]);
    const kids = await createCategory(tenantId, "Kids");
    if ("problem" in kids) throw new Error(kids.problem);
    expect(await createCategory(tenantId, "kids")).toHaveProperty("problem");
    await change("a", "Kids");
    await change("b", "Kids", true);
    await prisma.budget.create({ data: { tenantId, categoryPrimary: "Kids", amount: 100 } });

    await renameCategory(tenantId, kids.id, "Children");
    await sync([{ id: "c", name: "Toys" }]);
    expect(await categories("a", "b", "c")).toEqual(["Children", "Children", "Children"]);
    expect(await resolveCategory(run, "children")).toBe("Children");
    const now = new Date("2026-12-20T12:00:00Z");
    expect((await getBudgetGoalData(tenantId, now)).budgets).toMatchObject([
      { categoryLabel: "Children", spent: 60, cap: 100 },
    ]);

    expect(await deleteCategory("someone-else", kids.id)).toBe(false);
    expect(await deleteCategory(tenantId, kids.id)).toBe(true);
    expect(await categories("a", "b", "c")).toEqual(Array(3).fill("FOOD_AND_DRINK"));
    expect((await getBudgetGoalData(tenantId, now)).budgets).toEqual([]);
  });

  it("removing a merchant in Settings puts its transactions back", async () => {
    await sync([{ id: "a" }, { id: "b" }]);
    await change("a", "TRAVEL", true);
    const [{ id }] = await prisma.categoryRule.findMany({ where: { tenantId } });
    expect(await deleteCategoryRule("someone-else", id)).toBe(false);
    expect(await deleteCategoryRule(tenantId, id)).toBe(true);
    expect(await categories("a", "b")).toEqual(["FOOD_AND_DRINK", "FOOD_AND_DRINK"]);
  });

  it("doesn't lose what someone picks while a sync runs", async () => {
    await sync([{ id: "a" }, { id: "b" }]);
    const [a, b] = [await row("a"), await row("b")];
    // Lands between the sync reading the transaction and saving it.
    const read = prisma.plaidTransaction.findUnique.bind(prisma.plaidTransaction);
    let picked = false;
    vi.spyOn(prisma.plaidTransaction, "findUnique").mockImplementation(((args: never) =>
      (async () => {
        const found = await read(args);
        if (!picked && found) {
          picked = true;
          await changeCategory(tenantId, a.id, { category: "TRAVEL", everywhere: false });
          await changeCategory(tenantId, b.id, { category: "PERSONAL_CARE", everywhere: true });
        }
        return found;
      })()) as never);
    await sync(
      [{ id: "c" }],
      [
        { id: "a", primary: "MEDICAL" },
        { id: "b", primary: "MEDICAL" },
      ]
    );
    vi.restoreAllMocks();
    expect(picked).toBe(true);
    expect(await categories("a", "b", "c")).toEqual(["TRAVEL", "PERSONAL_CARE", "PERSONAL_CARE"]);
    expect((await row("a")).bankCategoryPrimary).toBe("MEDICAL");
  });

  it("carries choices over when a bank is linked again", async () => {
    await sync([{ id: "a" }, { id: "b", name: "Bakery" }, { id: "c", amount: 7 }]);
    await change("a", "TRAVEL");
    await change("c", "MEDICAL");
    await prisma.plaidTransaction.updateMany({
      where: { tenantId },
      data: { source: "plaid_previous" },
    });
    // Two alike in amount: the name tells them apart. The third is called something else now.
    await sync([
      { id: "b2", name: "Bakery" },
      { id: "a2" },
      { id: "c2", amount: 7, name: "METRO STORE" },
    ]);
    await dropReplacedTransactions(itemId);
    expect(await categories("a2", "b2", "c2")).toEqual(["TRAVEL", "FOOD_AND_DRINK", "MEDICAL"]);
    expect(await prisma.plaidTransaction.count({ where: { tenantId } })).toBe(3);
  });
});
