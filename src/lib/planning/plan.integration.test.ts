// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
// It creates its own tenants and deletes them afterwards.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  process.env.APP_TIMEZONE = "America/Toronto";
  return url;
});

import { getInsights } from "@/lib/insights/getInsights";
import { getPlanData } from "@/lib/planning/getPlanData";
import { prisma } from "@/lib/prisma";
import { getRecapData } from "@/lib/recap/getRecapData";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
/** 10 pm on December 20 in Toronto, which is already the 21st in UTC. */
const now = new Date("2026-12-21T03:00:00Z");

describe.skipIf(!databaseUrl)("planning against a real database", () => {
  const slug = `plan-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let tenantId = "";
  let otherId = "";

  beforeAll(async () => {
    const [tenant, other] = await Promise.all(
      [slug, `${slug}-other`].map((s) =>
        prisma.tenant.create({ data: { slug: s, name: s, kind: "DEMO" } })
      )
    );
    tenantId = tenant.id;
    otherId = other.id;
    const item = await prisma.plaidItem.create({
      data: { tenantId, plaidItemId: slug, accessTokenEncrypted: "test", lastSyncAt: now },
    });
    const account = (
      name: string,
      type: string,
      subtype: string,
      balance: number,
      limit?: number
    ) =>
      prisma.plaidAccount.create({
        data: {
          tenantId,
          itemId: item.id,
          plaidAccountId: `${slug}-${name}`,
          name,
          type,
          subtype,
          currentBalance: balance,
          limit,
        },
      });
    const chequing = await account("Chequing", "depository", "checking", 3000);
    await account("Savings", "depository", "savings", 1000);
    const card = await account("Visa", "credit", "credit card", -400, 1000);

    let n = 0;
    const row = (date: string, amount: number, name: string, category: string) => ({
      tenantId,
      itemId: item.id,
      accountId: chequing.id,
      plaidTransactionId: `${slug}-${(n += 1)}`,
      name,
      amount,
      date: day(date),
      categoryPrimary: category,
      raw: {},
    });
    const rows = [];
    for (let i = 0; i < 12; i += 1) {
      const at = (offset: number) =>
        new Date(day("2026-12-18").getTime() - (i * 14 + offset) * 86_400_000)
          .toISOString()
          .slice(0, 10);
      rows.push(row(at(0), -2000, "ACME PAYROLL", "INCOME"));
      rows.push(row(at(1), 70, "Grocer", "FOOD_AND_DRINK"));
      rows.push(row(at(8), 70, "Grocer", "FOOD_AND_DRINK"));
    }
    for (const month of ["07", "08", "09", "10", "11", "12"]) {
      rows.push(row(`2026-${month}-01`, 1000, "LANDLORD INC", "RENT_AND_UTILITIES"));
    }
    await prisma.plaidTransaction.createMany({ data: rows });
    await prisma.recurringExpense.createMany({
      data: [
        {
          tenantId,
          name: "Rent",
          merchantPattern: "LANDLORD",
          amount: 1000,
          frequency: "monthly",
          nextDueDate: day("2026-12-01"),
          accrualPerCycle: 500,
          confirmed: true,
        },
        {
          tenantId,
          name: "Maybe a bill",
          amount: 10,
          frequency: "monthly",
          accrualPerCycle: 5,
        },
      ],
    });
    await prisma.debt.createMany({
      data: [
        { tenantId, accountId: card.id, name: "Visa", aprPct: 20, minPayment: 25 },
        { tenantId, name: "Car", balance: 5000, aprPct: 6, minPayment: 150 },
        { tenantId: otherId, name: "Someone else's", balance: 9, aprPct: 1, minPayment: 1 },
      ],
    });
  });

  afterAll(async () => {
    await prisma.tenant.deleteMany({ where: { id: { in: [tenantId, otherId] } } });
    await prisma.$disconnect();
  });

  it("builds the forecast inputs from accounts, deposits and bills", async () => {
    const plan = await getPlanData(tenantId, now);
    expect(plan.today).toBe("2026-12-20");
    expect(plan.forecast).toMatchObject({
      startBalance: 3000,
      savingsBalance: 1000,
      unconfirmedBills: 1,
      cardDateAssumed: true,
      pay: {
        rule: { frequency: "biweekly" },
        amount: 2000,
        lastDate: "2026-12-18",
        source: "detected",
      },
    });
    // $70 a week. Rent is a bill, so it isn't counted here as well.
    expect(plan.forecast.everyday.perDay).toBeCloseTo(10);
    expect(plan.forecast.events.filter((e) => e.date <= "2027-01-15")).toEqual([
      { date: "2027-01-01", label: "Paycheque", amount: 2000, kind: "income" },
      { date: "2027-01-01", label: "Rent", amount: -1000, kind: "bill" },
      { date: "2027-01-10", label: "Card balance", amount: -400, kind: "card" },
      { date: "2027-01-15", label: "Paycheque", amount: 2000, kind: "income" },
    ]);
  });

  it("joins debts to their accounts and keeps tenants apart", async () => {
    const { debts } = await getPlanData(tenantId, now);
    expect(debts).toEqual([
      expect.objectContaining({ name: "Visa", balance: 400, aprPct: 20, minPayment: 25 }),
      expect.objectContaining({ name: "Car", accountId: null, balance: 5000 }),
    ]);
  });

  it("hides a dismissed insight for that tenant only", async () => {
    const before = await getInsights(tenantId, now);
    const cardUse = before.find((insight) => insight.kind === "card_use");
    expect(cardUse?.title).toBe("Visa is at 40% of its limit");
    await prisma.insightDismissal.create({ data: { tenantId: otherId, key: cardUse!.key } });
    expect(await getInsights(tenantId, now)).toHaveLength(before.length);
    await prisma.insightDismissal.create({ data: { tenantId, key: cardUse!.key } });
    expect(await getInsights(tenantId, now)).toHaveLength(before.length - 1);
  });

  it("recaps the month in the user's timezone", async () => {
    const { month, recap, nextMonth } = await getRecapData(tenantId, "2099-01", now);
    expect(month).toBe("2026-12");
    expect(nextMonth).toBeNull();
    // Rent, plus groceries on the 3rd, 10th and 17th.
    expect(recap.spent).toBe(1210);
    expect(recap.days.find((d) => d.date === "2026-12-01")).toMatchObject({
      spent: 0,
      bills: 1000,
    });
  });
});
