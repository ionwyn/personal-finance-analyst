// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  return url;
});

import { getDashboardData, getTransactionsForTenant } from "@/lib/analytics";
import { appToday } from "@/lib/app-day";
import { addUtcDays } from "@/lib/calendar/dates";
import { fetchTopAggregates } from "@/lib/assistant/query";
import { prisma } from "@/lib/prisma";
import { getRecapData } from "@/lib/recap/getRecapData";
import { searchTenant } from "@/lib/search/global-search";
import { getTransactionExportRows } from "@/lib/transaction-export";
import { validDay } from "@/lib/transaction-filters";

it("takes only days that exist", () => {
  expect(["2026-02-28", "2026-02-30", "2026-2-3", "abc", "", undefined].map(validDay)).toEqual([
    "2026-02-28",
    ...Array(5).fill(undefined),
  ]);
});

describe.skipIf(!databaseUrl)("finding transactions", () => {
  const slug = `find-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let tenantId = "";

  beforeAll(async () => {
    tenantId = (await prisma.tenant.create({ data: { slug, name: slug, kind: "PERSONAL" } })).id;
    const item = await prisma.plaidItem.create({
      data: { tenantId, plaidItemId: slug, accessTokenEncrypted: "test" },
    });
    const account = (name: string) =>
      prisma.plaidAccount.create({
        data: {
          tenantId,
          itemId: item.id,
          plaidAccountId: `${slug}-${name}`,
          name,
          type: "depository",
        },
      });
    const [chequing, visa] = [await account("Everyday Chequing"), await account("TD Visa")];
    const add = (name: string, accountId: string, more: Record<string, unknown> = {}) =>
      prisma.plaidTransaction.create({
        data: {
          tenantId,
          itemId: item.id,
          accountId,
          plaidTransactionId: `${slug}-${name}`,
          name,
          amount: 10,
          date: new Date(),
          raw: {},
          ...more,
        },
      });
    await add("Noodle bar", visa.id, { categoryPrimary: "FOOD_AND_DRINK" });
    await add("Daycare", chequing.id, { categoryPrimary: "Kids" });
    await add("100% Juice", chequing.id);
    const real = await add("To savings", chequing.id, { amount: 200, txnType: "savings" });
    await add("Swept to savings", chequing.id, {
      amount: 200,
      txnType: "savings",
      source: "manual_sweep",
      supersededById: real.id,
    });
  });

  afterAll(async () => {
    if (tenantId) await prisma.tenant.delete({ where: { id: tenantId } });
    await prisma.$disconnect();
  });

  const everywhere = async (q: string) => {
    const [page, file] = await Promise.all([
      getTransactionsForTenant({ tenantSlug: slug, q }),
      getTransactionExportRows({ tenantSlug: slug, q }),
    ]);
    const names = page.rows.map((row) => row.rawName).sort();
    expect(file.map((row) => row.name).sort()).toEqual(names);
    return names;
  };

  it("searches what a row shows: its name, its category in words and its account", async () => {
    expect(await everywhere("noodle")).toEqual(["Noodle bar"]);
    expect(await everywhere("food and drink")).toEqual(["Noodle bar"]);
    expect(await everywhere("kids")).toEqual(["Daycare"]);
    expect(await everywhere("uncategorized")).toEqual(["100% Juice", "To savings"]);
    expect(await everywhere("td visa")).toEqual(["Noodle bar"]);
  });

  it("takes signs that mean something in SQL as they are", async () => {
    expect(await everywhere("%")).toEqual(["100% Juice"]);
    expect(await everywhere("_")).toEqual(["Noodle bar"]);
    expect((await searchTenant(tenantId, "0%")).transactionTotal).toBe(1);
    expect((await searchTenant(tenantId, "%%")).transactionTotal).toBe(0);
  });

  it("shows a savings move once, after the bank's own row replaced the one noted by hand", async () => {
    expect(await everywhere("savings")).toEqual(["To savings"]);
    expect((await searchTenant(tenantId, "savings")).transactionTotal).toBe(1);
    const { recentTransactions } = await getDashboardData(slug);
    expect(recentTransactions.map((t) => t.rawName)).not.toContain("Swept to savings");
    const totals = await fetchTopAggregates(slug, { q: "savings", bucket: undefined }, "merchant");
    expect(totals.rows.map((row) => row.label)).not.toContain("Swept to savings");

    const all = await getTransactionExportRows({ tenantSlug: slug, includeUntracked: true });
    expect(all).toHaveLength(5);
  });

  it("shows the same week and month on the dashboard as the page its links open", async () => {
    const noodle = { name: "Noodle bar", tenantId };
    for (const [period, days] of [
      ["categorySpend7d", 7],
      ["categorySpend30d", 30],
    ] as const) {
      const counted = async (daysAgo: number) => {
        const date = addUtcDays(appToday(), -daysAgo);
        await prisma.plaidTransaction.updateMany({ where: noodle, data: { date } });
        const data = await getDashboardData(slug);
        return data[period].some((c) => c.category === "FOOD_AND_DRINK");
      };
      expect(await counted(days - 1), period).toBe(true);
      expect(await counted(days), period).toBe(false);
    }
  });

  it("starts the recaps with the first transaction that's counted", async () => {
    const old = await prisma.plaidAccount.findFirstOrThrow({ where: { tenantId } });
    const hidden = await prisma.plaidAccount.create({
      data: {
        tenantId,
        itemId: old.itemId,
        plaidAccountId: `${slug}-hidden`,
        name: "Hidden",
        type: "depository",
        tracked: false,
      },
    });
    await prisma.plaidTransaction.create({
      data: {
        tenantId,
        itemId: old.itemId,
        accountId: hidden.id,
        plaidTransactionId: `${slug}-hidden`,
        name: "Before tracking",
        amount: 5,
        date: new Date("2020-01-05"),
        raw: {},
      },
    });
    expect((await getRecapData(tenantId, "2020-02")).previousMonth).toBeNull();
  });

  it("ignores a day that isn't one", async () => {
    expect((await getTransactionsForTenant({ tenantSlug: slug, from: "abc" })).total).toBe(4);
  });
});
