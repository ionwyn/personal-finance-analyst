// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  return url;
});

import { getBudgetGoalData } from "@/lib/budgets/getBudgetGoalData";
import { prisma } from "@/lib/prisma";

describe.skipIf(!databaseUrl)("savings goals", () => {
  const run = `goals-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let tenantId: string;

  beforeAll(async () => {
    tenantId = (await prisma.tenant.create({ data: { slug: run, name: run, kind: "PERSONAL" } }))
      .id;
    const item = await prisma.plaidItem.create({
      data: { tenantId, plaidItemId: run, accessTokenEncrypted: "test" },
    });
    const { id: accountId } = await prisma.plaidAccount.create({
      data: {
        tenantId,
        itemId: item.id,
        plaidAccountId: run,
        name: "Chequing",
        type: "depository",
      },
    });
    const place = await prisma.savingsDestination.create({
      data: { tenantId, accountName: "Wealthsimple", matchPattern: "Wealthsimple" },
    });
    const goal = (name: string, targetAmount: number, more: object) => ({
      tenantId,
      name,
      targetAmount,
      ...more,
    });
    await prisma.savingsGoal.createMany({
      data: [
        goal("Car", 5000, {
          savingsDestinationId: place.id,
          targetDate: new Date("2028-01-01"),
        }),
        goal("Trip", 1000, {
          savingsDestinationId: place.id,
          targetDate: new Date("2027-06-01"),
        }),
        goal("Jar", 300, { manualAmount: 120 }),
      ],
    });
    let n = 0;
    const row = (amount: number, more: object = {}) => ({
      tenantId,
      itemId: item.id,
      accountId,
      plaidTransactionId: `${run}-${(n += 1)}`,
      name: "WEALTHSIMPLE EFT",
      amount,
      txnType: amount > 0 ? "savings" : "expense",
      date: new Date(`2026-10-${10 + n}T00:00:00Z`),
      raw: {},
      ...more,
    });
    await prisma.plaidTransaction.createMany({
      data: [
        row(1500),
        row(-200, { categoryPrimary: "TRANSFER_IN" }),
        // None of these is savings coming back.
        row(-90, { categoryPrimary: "INCOME", categoryDetailed: "INCOME_INTEREST_EARNED" }),
        row(-80, { txnType: "income" }),
        row(-70, { categoryPrimary: "FOOD_AND_DRINK", categorySource: "manual" }),
        row(-60, { removed: true }),
        row(-50, { name: "Something else" }),
      ] as never,
    });
  });
  afterAll(async () => {
    if (tenantId) await prisma.tenant.delete({ where: { id: tenantId } });
    await prisma.$disconnect();
  });

  it("counts each transfer once, and takes off what came back", async () => {
    const { goals } = await getBudgetGoalData(tenantId, new Date("2026-12-01T12:00:00Z"));
    const saved = Object.fromEntries(goals.map((goal) => [goal.name, goal.saved]));
    expect(saved).toEqual({ Trip: 1000, Car: 300, Jar: 120 });
    const shared = Object.fromEntries(goals.map((goal) => [goal.name, goal.sharedWith]));
    expect(shared).toEqual({ Trip: ["Car"], Car: ["Trip"], Jar: [] });
  });
});
