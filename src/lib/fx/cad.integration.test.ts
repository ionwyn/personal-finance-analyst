// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  return url;
});
const getHistoricalCadRates = vi.hoisted(() => vi.fn());
vi.mock("@/lib/market-data", async (original) => ({
  ...(await original<typeof import("@/lib/market-data")>()),
  getHistoricalCadRates,
}));

import { getDashboardData, getTransactionsForTenant } from "@/lib/analytics";
import { appToday } from "@/lib/app-day";
import { addUtcDays, toISODate } from "@/lib/calendar/dates";
import { convertWaiting } from "@/lib/fx/cad";
import { upsertPlaidAccounts } from "@/lib/plaid/accounts";
import { prisma } from "@/lib/prisma";

describe.skipIf(!databaseUrl)("money in other currencies", () => {
  const slug = `fx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const today = appToday();
  const lastWeek = addUtcDays(today, -7);
  let tenantId = "";
  let itemId = "";
  let otherTenantId = "";

  const account = (name: string, code: string | null, balance: number) => ({
    tenantId,
    itemId,
    plaidAccountId: `${slug}-${name}`,
    name,
    type: "depository",
    isoCurrencyCode: code,
    currentBalance: balance,
    availableBalance: balance,
  });

  beforeAll(async () => {
    const tenant = await prisma.tenant.create({ data: { slug, name: slug, kind: "PERSONAL" } });
    tenantId = tenant.id;
    const item = await prisma.plaidItem.create({
      data: { tenantId, plaidItemId: `${slug}-item`, accessTokenEncrypted: "test" },
    });
    itemId = item.id;

    // As everything was saved before amounts were converted.
    const cad = await prisma.plaidAccount.create({ data: account("cad", "CAD", 1000) });
    const usd = await prisma.plaidAccount.create({ data: account("usd", "USD", 1000) });
    const row = (accountId: string, name: string, code: string | null, amount: number) => ({
      tenantId,
      itemId,
      accountId,
      plaidTransactionId: `${slug}-${name}`,
      name,
      amount,
      isoCurrencyCode: code,
      unofficialCurrencyCode: code ? null : "BTC",
      categoryPrimary: "FOOD_AND_DRINK",
      date: today,
      raw: {},
    });
    await prisma.plaidTransaction.createMany({
      data: [
        row(cad.id, "cad", "CAD", 100),
        row(usd.id, "usd", "USD", 100),
        { ...row(usd.id, "older", "USD", 10), date: lastWeek },
        row(usd.id, "coins", null, 5),
      ],
    });
    await prisma.balanceSnapshot.create({
      data: {
        tenantId,
        accountId: usd.id,
        currentBalance: 900,
        isoCurrencyCode: "USD",
        capturedAt: lastWeek,
        raw: { balances: { current: 900, available: null, limit: null } },
      },
    });

    const other = await prisma.tenant.create({
      data: { slug: `${slug}-other`, name: slug, kind: "PERSONAL" },
    });
    otherTenantId = other.id;
    const otherItem = await prisma.plaidItem.create({
      data: { tenantId: other.id, plaidItemId: `${slug}-o`, accessTokenEncrypted: "test" },
    });
    await prisma.plaidAccount.create({
      data: {
        ...account("other", "USD", 50),
        tenantId: other.id,
        itemId: otherItem.id,
      },
    });
  });

  afterAll(async () => {
    await prisma.tenant.deleteMany({ where: { id: { in: [tenantId, otherTenantId] } } });
    await prisma.$disconnect();
  });

  const spend = async () => (await getTransactionsForTenant({ tenantSlug: slug })).spend;
  const find = (name: string) =>
    prisma.plaidTransaction.findUniqueOrThrow({ where: { plaidTransactionId: `${slug}-${name}` } });

  it("counts nothing in another currency while there's no rate for it", async () => {
    getHistoricalCadRates.mockResolvedValue([]);
    await convertWaiting(tenantId);
    expect(await spend()).toBe(100);
    expect((await getDashboardData(slug)).totals.cashBalance).toBe(1000);
    expect((await find("usd")).originalAmount?.toNumber()).toBe(100);
  });

  it("converts what was waiting once there are rates, each at its own day's", async () => {
    getHistoricalCadRates.mockResolvedValue([
      { date: toISODate(lastWeek), rate: 1.5 },
      { date: toISODate(today), rate: 1.4 },
    ]);
    await convertWaiting(tenantId);
    await convertWaiting(tenantId); // Twice must be the same as once.

    expect((await find("usd")).amount.toNumber()).toBe(140);
    expect((await find("older")).amount.toNumber()).toBe(15);
    expect((await find("cad")).originalAmount).toBeNull();
    const coins = await find("coins");
    expect([coins.amount.toNumber(), coins.originalAmount?.toNumber()]).toEqual([0, 5]);
    expect(await spend()).toBe(100 + 140 + 15);

    const snapshot = await prisma.balanceSnapshot.findFirstOrThrow({ where: { tenantId } });
    expect(snapshot.currentBalance?.toNumber()).toBe(1350);
    const { totals, institutions } = await getDashboardData(slug);
    expect(totals.cashBalance).toBe(1000 + 1400);
    expect(institutions[0].total).toBe(2400);
    const shown = institutions[0].accounts.map((a) => a.originalBalance);
    expect(shown).toEqual([null, { value: 1000, currency: "USD", rate: 1.4 }]);
  });

  it("only touches the workspace it was asked about", async () => {
    const [other] = await prisma.plaidAccount.findMany({ where: { tenantId: otherTenantId } });
    expect(other.currentBalance?.toNumber()).toBe(50);
    expect(other.originalCurrent).toBeNull();
    await convertWaiting();
    const [converted] = await prisma.plaidAccount.findMany({ where: { tenantId: otherTenantId } });
    expect(converted.currentBalance?.toNumber()).toBe(70);
  });

  it("converts balances as they arrive from the bank", async () => {
    await upsertPlaidAccounts({
      tenantId,
      itemId,
      captureSnapshot: true,
      accounts: [
        {
          account_id: `${slug}-usd`,
          name: "usd",
          official_name: null,
          mask: null,
          type: "depository",
          subtype: "checking",
          balances: {
            current: 2000,
            available: 1500,
            limit: null,
            iso_currency_code: "USD",
            unofficial_currency_code: null,
          },
        } as never,
      ],
    });
    const saved = await prisma.plaidAccount.findUniqueOrThrow({
      where: { plaidAccountId: `${slug}-usd` },
      include: { balanceSnapshots: { orderBy: { capturedAt: "desc" }, take: 1 } },
    });
    expect(saved.currentBalance?.toNumber()).toBe(2800);
    expect(saved.originalAvailable?.toNumber()).toBe(1500);
    expect(saved.balanceSnapshots[0].currentBalance?.toNumber()).toBe(2800);
  });
});
