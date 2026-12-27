// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  return url;
});
vi.mock("@/lib/market-data", () => ({
  getMarketDataService: () => ({ getPositionMarketData: async () => null }),
}));
vi.mock("./intel-loader", () => ({ loadSymbolIntel: async () => null }));

import { getPositionDetail } from "@/lib/investments/position-loader";
import { prisma } from "@/lib/prisma";

describe.skipIf(!databaseUrl)("a position's returns", () => {
  const run = `position-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let tenantId: string;

  beforeAll(async () => {
    tenantId = (await prisma.tenant.create({ data: { slug: run, name: run, kind: "PERSONAL" } }))
      .id;
    const connection = await prisma.snapTradeConnection.create({
      data: { tenantId, snapTradeAuthorizationId: run, brokerageName: "Broker" },
    });
    const { id: accountId } = await prisma.snapTradeAccount.create({
      data: { tenantId, connectionId: connection.id, snapTradeAccountId: run, name: "TFSA" },
    });
    const holding = (symbol: string, units: number, costCad: number, marketValueCad: number) => ({
      tenantId,
      accountId,
      symbol,
      assetType: "STOCK",
      currency: "CAD",
      units,
      price: marketValueCad / units,
      avgCost: costCad / units,
      marketValueNative: marketValueCad,
      marketValueCad,
      costNative: costCad,
      costCad,
      pnlCad: marketValueCad - costCad,
    });
    await prisma.snapTradePosition.createMany({
      data: [holding("SOLD.TO", 6, 600, 900), holding("OLD.TO", 50, 500, 600)],
    });
    let n = 0;
    const entry = (
      symbolNorm: string,
      day: string,
      activityType: string,
      activitySubType: string | null,
      units: number,
      cashAmount: number
    ) => ({
      tenantId,
      accountId,
      accountExternalId: run,
      accountType: "TFSA",
      tradeDate: new Date(`${day}T00:00:00Z`),
      activityType,
      activitySubType,
      symbolNorm,
      units,
      cashAmount,
      dedupeKey: `${run}-${(n += 1)}`,
    });
    await prisma.brokerLedgerEntry.createMany({
      data: [
        entry("SOLD", "2020-01-02", "Trade", "BUY", 10, 1000),
        entry("SOLD", "2020-02-03", "Trade", "SELL", -4, -700),
        // More rows than the page lists. The first purchase is older than all of them.
        ...Array.from({ length: 300 }, () => entry("SOLD", "2021-01-04", "Dividend", null, 0, -1)),
        entry("OLD", "2024-01-02", "Trade", "SELL", -5, -90),
      ],
    });
  });
  afterAll(async () => {
    if (tenantId) await prisma.tenant.delete({ where: { id: tenantId } });
    await prisma.$disconnect();
  });

  it("counts what was sold and every dividend, however long ago", async () => {
    const position = await getPositionDetail(tenantId, "SOLD.TO");
    expect(position?.activity).toHaveLength(250);
    expect(position?.performance).toMatchObject({
      openPlCad: 300,
      realizedCad: 300,
      saleCount: 1,
      dividendsCad: 300,
      dividendCount: 300,
      totalReturnCad: 900,
      // On the $600 still held and the $400 that was sold.
      totalReturnPct: 90,
    });
  });

  it("leaves out sold shares when the history doesn't show their cost", async () => {
    const position = await getPositionDetail(tenantId, "OLD.TO");
    expect(position?.performance).toMatchObject({
      realizedCad: null,
      saleCount: 1,
      totalReturnCad: 100,
      totalReturnPct: 20,
    });
  });
});
