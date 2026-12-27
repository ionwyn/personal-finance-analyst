// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  return url;
});

import { seedCycleDefaultsForTenant } from "@/lib/cycles/seed";
import { prisma } from "@/lib/prisma";
import { getSetup, isSettingUp } from "@/lib/setup/getSetup";
import { nextStep, setupProgress } from "@/lib/setup/steps";

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe("setup steps", () => {
  it("go in order, and only a linked bank ticks off the first", () => {
    const marked = ["payday", "bills", "buffer", "bank"];
    expect(nextStep(setupProgress({ hasBank: false, hasPayday: true, marked }))).toBe("bank");
    expect(nextStep(setupProgress({ hasBank: true, hasPayday: false, marked: [] }))).toBe("payday");
    expect(nextStep(setupProgress({ hasBank: true, hasPayday: true, marked: [] }))).toBe("bills");
    expect(nextStep(setupProgress({ hasBank: true, hasPayday: true, marked }))).toBeNull();
  });
});

describe.skipIf(!databaseUrl)("the setup guide against a real database", () => {
  let tenantId: string;

  beforeEach(async () => {
    vi.useFakeTimers({ now: new Date("2026-12-20T16:00:00Z"), toFake: ["Date"] });
    const slug = `setup-${Math.random().toString(36).slice(2, 10)}`;
    tenantId = (await prisma.tenant.create({ data: { slug, name: slug, kind: "PERSONAL" } })).id;
  });
  afterEach(async () => {
    vi.useRealTimers();
    await prisma.tenant.delete({ where: { id: tenantId } });
  });
  afterAll(() => prisma.$disconnect());

  async function linkBank(deposits: [string, number, string, string, string][]) {
    const item = await prisma.plaidItem.create({
      data: { tenantId, plaidItemId: tenantId, accessTokenEncrypted: "test" },
    });
    const account = await prisma.plaidAccount.create({
      data: {
        tenantId,
        itemId: item.id,
        plaidAccountId: tenantId,
        name: "Chequing",
        type: "depository",
        currentBalance: 1500,
      },
    });
    await prisma.plaidTransaction.createMany({
      data: deposits.map(([date, amount, name, categoryPrimary, categoryDetailed], i) => ({
        tenantId,
        itemId: item.id,
        accountId: account.id,
        plaidTransactionId: `${tenantId}-${i}`,
        date: day(date),
        amount: -amount,
        name,
        categoryPrimary,
        categoryDetailed,
        raw: {},
      })),
    });
  }

  it("starts with linking a bank, for someone who has never opened Settings", async () => {
    expect(await isSettingUp(tenantId)).toBe(true);
    const setup = await getSetup(tenantId);
    expect(setup).toMatchObject({ found: null, arriving: false, result: null, candidates: [] });
    expect(nextStep(setup!.done)).toBe("bank");
    // The made-up payday that cycles start from isn't passed off as theirs.
    expect(setup!.payday).toMatchObject({ payFrequency: "biweekly", lastPaycheckDate: null });
  });

  it("says so while the bank is still sending transactions", async () => {
    await linkBank([]);
    expect(await getSetup(tenantId)).toMatchObject({ arriving: true, found: null });
  });

  it("suggests pay the bank calls a transfer, not bigger moves between their own accounts", async () => {
    const months = ["08", "09", "10", "11"];
    await linkBank([
      ...months.map((m, i): [string, number, string, string, string] => [
        ["2026-08-14", "2026-09-15", "2026-10-15", "2026-11-13"][i],
        1800,
        `ACME CORP PAY 00${m}`,
        "TRANSFER_IN",
        "TRANSFER_IN_DEPOSIT",
      ]),
      ...["2026-08-31", "2026-09-30", "2026-10-30", "2026-11-30"].map(
        (date): [string, number, string, string, string] => [
          date,
          1800,
          `ACME CORP PAY 00${date.slice(5, 7)}`,
          "TRANSFER_IN",
          "TRANSFER_IN_DEPOSIT",
        ]
      ),
      ...months.map((m): [string, number, string, string, string] => [
        `2026-${m}-01`,
        9000,
        "FROM SAVINGS",
        "TRANSFER_IN",
        "TRANSFER_IN_ACCOUNT_TRANSFER",
      ]),
    ]);
    const setup = await getSetup(tenantId);
    expect(setup!.found).toMatchObject({
      name: "ACME CORP PAY",
      amount: 1800,
      frequency: "semimonthly",
      countsAsIncome: false,
    });
    expect(setup!.payday).toEqual({
      payFrequency: "semimonthly",
      lastPaycheckDate: null,
      payDays: [15, 31],
      payWeekendRule: "before",
    });
  });

  it("ends with what's safe to save, and doesn't come back once closed", async () => {
    await linkBank([["2026-12-11", 2000, "ACME", "INCOME", "INCOME_WAGES"]]);
    await seedCycleDefaultsForTenant(tenantId);
    const save = (data: object) => prisma.userSettings.update({ where: { tenantId }, data });
    await save({
      payFrequency: "monthly",
      payDays: [31],
      sweepBuffer: 200,
      setupStepsDone: ["bills", "buffer"],
    });
    expect((await getSetup(tenantId))!.result).toEqual({
      safeToSave: 1300,
      shortBy: 0,
      nextPayday: "2026-12-31",
    });
    await save({ sweepBuffer: 2000 });
    expect((await getSetup(tenantId))!.result).toMatchObject({ safeToSave: 0, shortBy: 500 });
    await save({ setupFinishedAt: new Date() });
    expect(await getSetup(tenantId)).toBeNull();
    expect(await isSettingUp(tenantId)).toBe(false);
  });
});
