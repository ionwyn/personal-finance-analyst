// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  return url;
});

import { getCalculatorData } from "@/lib/calculator/getCalculatorData";
import { closeOverdueCycles } from "@/lib/cycles/close";
import { alignPayCycles } from "@/lib/cycles/generate";
import { getCurrentCycleData } from "@/lib/cycles/getCurrentCycle";
import { reclassifyTenant } from "@/lib/cycles/reclassify";
import { seedCycleDefaultsForTenant } from "@/lib/cycles/seed";
import { getPlanData } from "@/lib/planning/getPlanData";
import { prisma } from "@/lib/prisma";

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe.skipIf(!databaseUrl)("pay cycles against a real database", () => {
  let tenantId: string;

  beforeEach(async () => {
    const slug = `cycles-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    tenantId = (await prisma.tenant.create({ data: { slug, name: slug, kind: "PERSONAL" } })).id;
  });

  afterEach(async () => {
    await prisma.tenant.delete({ where: { id: tenantId } });
  });

  afterAll(() => prisma.$disconnect());

  async function linkAccount(type: "depository" | "credit", currentBalance: number) {
    const id = `${tenantId}-${type}`;
    const item = await prisma.plaidItem.create({
      data: { tenantId, plaidItemId: id, accessTokenEncrypted: "test" },
    });
    return prisma.plaidAccount.create({
      data: { tenantId, itemId: item.id, plaidAccountId: id, name: type, type, currentBalance },
    });
  }

  it("doesn't call a new person short of money", async () => {
    const before = await getCurrentCycleData(tenantId, day("2026-06-10"));
    expect(before).toMatchObject({ hasBankAccount: false, safeToSweep: { overCommitted: false } });
    expect(Number(before?.safeToSweep.rawAmount)).toBe(0);

    // A card alone still says nothing about how much cash there is.
    await linkAccount("credit", 400);
    const cardOnly = await getCurrentCycleData(tenantId, day("2026-06-10"));
    expect(cardOnly?.safeToSweep.overCommitted).toBe(false);

    await linkAccount("depository", 1000);
    const linked = await getCurrentCycleData(tenantId, day("2026-06-10"));
    // 1000 in the bank, less 400 on the card and the usual 100 buffer.
    expect(linked).toMatchObject({ hasBankAccount: true });
    expect(Number(linked?.safeToSweep.amount)).toBe(500);
  });

  describe("when paydays change", () => {
    let accountId: string;
    let itemId: string;
    let n = 0;

    beforeEach(async () => {
      vi.useFakeTimers({ now: new Date("2026-06-20T16:00:00Z"), toFake: ["Date"] });
      ({ id: accountId, itemId } = await linkAccount("depository", 5000));
      await prisma.userSettings.create({
        data: { tenantId, payFrequency: "biweekly", lastPaycheckDate: day("2026-06-12") },
      });
    });
    afterEach(() => vi.useRealTimers());

    const add = (date: string, amount: number, name: string, more = {}) =>
      prisma.plaidTransaction.create({
        data: {
          tenantId,
          itemId,
          accountId,
          plaidTransactionId: `${tenantId}-${(n += 1)}`,
          name,
          amount,
          date: day(date),
          raw: {},
          ...more,
        },
      });
    const bill = (name: string, amount: number, frequency: string, due: string) =>
      prisma.recurringExpense.create({
        data: {
          tenantId,
          name,
          amount,
          frequency,
          nextDueDate: day(due),
          accrualPerCycle: 0,
          confirmed: true,
          createdAt: day("2026-01-01"),
        },
      });
    const cycles = () =>
      prisma.payCycle.findMany({
        where: { tenantId },
        orderBy: { startDate: "asc" },
        include: { settlements: true, transactions: true },
      });
    const iso = (date: Date) => date.toISOString().slice(0, 10);
    const cycleOn = async (date: string) =>
      (await cycles()).find((c) => c.startDate <= day(date) && c.endDate >= day(date))!;
    const settle = async (recurringExpenseId: string, date: string, more = {}) => {
      const cycleId = (await cycleOn(date)).id;
      await prisma.committedSettlement.create({
        data: { tenantId, recurringExpenseId, cycleId, createdAt: day(date), ...more },
      });
    };
    const change = (data: object) => prisma.userSettings.update({ where: { tenantId }, data });

    it("redraws every cycle and moves everything in them by date", async () => {
      for (const date of ["2026-03-20", "2026-04-03", "2026-04-17", "2026-05-01", "2026-05-15"]) {
        await add(date, -2000, "ACME", { txnType: "income" });
      }
      await add("2026-04-05", 600, "AUTO", { txnType: "savings" });
      const note = await add("2026-04-15", 250, "Moved to savings", {
        txnType: "savings",
        source: "manual_sweep",
      });
      await add("2026-05-20", 80, "Shop");
      const rent = await bill("Rent", 1300, "monthly", "2026-06-01");
      const weekly = await bill("Cleaner", 60, "weekly", "2026-06-05");
      await alignPayCycles(tenantId);

      const before = await cycles();
      expect(iso(before[0].startDate)).toBe("2026-03-20");
      expect(iso(before[before.length - 1].endDate)).toBe("2026-06-25");
      expect(before.every((c) => c.startDate.getUTCDay() === 5)).toBe(true);
      expect(Number((await cycleOn("2026-04-15")).sweptAmount)).toBe(250);
      expect(Number((await cycleOn("2026-04-05")).fixedSavingsPull)).toBe(600);
      await prisma.payCycle.update({
        where: { id: (await cycleOn("2026-04-15")).id },
        data: { notes: "For the trip" },
      });
      // Paid a few days early, but it's the rent for May 1.
      await settle(rent.id, "2026-04-30", { method: "e-transfer" });
      await settle(rent.id, "2026-06-01", { transactionId: note.id });
      await settle(weekly.id, "2026-06-14", { method: "cash" });

      await change({ payFrequency: "monthly", payDays: [31], payWeekendRule: "before" });
      await alignPayCycles(tenantId);

      const after = await cycles();
      expect(after.map((c) => [iso(c.startDate), iso(c.endDate)])).toEqual([
        ["2026-02-27", "2026-03-30"],
        ["2026-03-31", "2026-04-29"],
        ["2026-04-30", "2026-05-28"],
        ["2026-05-29", "2026-06-29"],
      ]);
      for (const cycle of after) {
        for (const tx of cycle.transactions) {
          expect(tx.date >= cycle.startDate && tx.date <= cycle.endDate).toBe(true);
        }
      }
      expect(after.flatMap((c) => c.transactions)).toHaveLength(8);
      expect(after.map((c) => Number(c.incomeReceived))).toEqual([2000, 4000, 4000, 0]);
      expect(after.map((c) => Number(c.fixedSavingsPull))).toEqual([0, 600, 0, 0]);
      expect(after.map((c) => Number(c.sweptAmount))).toEqual([0, 250, 0, 0]);
      expect(after.map((c) => c.notes)).toEqual([null, "For the trip", null, null]);
      // The cleaner is due every week, and only two of those were paid.
      expect(after.map((c) => c.settlements.map((s) => [s.recurringExpenseId, s.method]))).toEqual([
        [],
        [],
        [[rent.id, "e-transfer"]],
        [[rent.id, null]],
      ]);
      expect(after[3].settlements[0].transactionId).toBe(note.id);
      const bills = await prisma.recurringExpense.findMany({
        where: { tenantId },
        orderBy: { name: "asc" },
      });
      expect(bills.map((b) => Number(b.accrualPerCycle))).toEqual([260, 1300]);
    });

    it("leaves the cycles alone when the paydays stay the same", async () => {
      await add("2026-05-20", 80, "Shop");
      await alignPayCycles(tenantId);
      const ids = (await cycles()).map((c) => c.id);
      await change({ lastPaycheckDate: day("2026-06-26") });
      await alignPayCycles(tenantId);
      expect((await cycles()).map((c) => c.id)).toEqual(ids);
    });

    it("redraws once when two pages ask at the same moment", async () => {
      for (let i = 1; i <= 28; i += 1)
        await add(`2026-05-${String(i).padStart(2, "0")}`, i, "Shop");
      await alignPayCycles(tenantId);
      await change({ payFrequency: "weekly" });
      await Promise.all(Array.from({ length: 6 }, () => getCurrentCycleData(tenantId)));
      const drawn = await cycles();
      drawn.slice(1).forEach((c, i) => {
        expect(c.startDate.getTime() - drawn[i].endDate.getTime()).toBe(86_400_000);
      });
      expect(drawn.flatMap((c) => c.transactions)).toHaveLength(28);
    });

    it("starts over when a sync adds a cycle halfway through", async () => {
      await add("2026-06-01", 80, "Shop");
      let redraw: Promise<unknown> | undefined;
      await prisma.$transaction(async (tx) => {
        // Not saved yet, so the redraw can't see it until it adds the same one.
        const cycle = { startDate: day("2026-06-12"), endDate: day("2026-06-25") };
        await tx.payCycle.create({ data: { tenantId, ...cycle } });
        redraw = alignPayCycles(tenantId);
        await new Promise((resolve) => setTimeout(resolve, 300));
      });
      await redraw;
      expect((await cycles()).map((c) => iso(c.startDate))).toEqual(["2026-05-29", "2026-06-12"]);
    });

    it("doesn't take a bill marked as paid off what was left over", async () => {
      await prisma.balanceSnapshot.create({
        data: {
          tenantId,
          accountId,
          currentBalance: 3000,
          capturedAt: day("2026-06-01"),
          raw: {},
        },
      });
      const rent = await bill("Rent", 1300, "monthly", "2026-06-01");
      await add("2026-05-20", 80, "Shop");
      await closeOverdueCycles(tenantId, day("2026-06-20"));
      expect(Number((await cycleOn("2026-06-01")).carryover)).toBe(1700);
      await settle(rent.id, "2026-06-01", { method: "cash" });
      await closeOverdueCycles(tenantId, day("2026-06-20"));
      expect(Number((await cycleOn("2026-06-01")).carryover)).toBe(3000);
      // Nothing is known about the balance before the first snapshot.
      expect((await cycleOn("2026-05-20")).carryover).toBeNull();
    });
  });

  describe("bills paid just before payday and due after it", () => {
    let account: { id: string; itemId: string };
    let n = 0;

    beforeEach(async () => {
      account = await linkAccount("depository", 5000);
      // Cycles start every second Friday: December 18, January 1, January 15.
      await prisma.userSettings.create({
        data: { tenantId, payFrequency: "biweekly", lastPaycheckDate: day("2026-12-18") },
      });
    });

    const pay = (date: string, amount: number, name = "LANDLORD INC") =>
      prisma.plaidTransaction.create({
        data: {
          tenantId,
          itemId: account.itemId,
          accountId: account.id,
          plaidTransactionId: `${tenantId}-${(n += 1)}`,
          name,
          amount,
          date: day(date),
          raw: {},
        },
      });
    const addBill = (due: string, amount = 1300, frequency = "monthly") =>
      prisma.recurringExpense.create({
        data: {
          tenantId,
          name: "Rent",
          merchantPattern: "LANDLORD",
          amount,
          frequency,
          nextDueDate: day(due),
          accrualPerCycle: 0,
          confirmed: true,
          createdAt: day("2026-01-01"),
        },
      });
    const onPayday = async (date: string) => {
      const data = await getCurrentCycleData(tenantId, day(date));
      const [row] = data!.committed;
      return {
        status: row.status,
        outstanding: Number(row.outstanding),
        safe: Number(data!.safeToSweep.amount),
        // What this cycle's own pay has to cover.
        reserved: Number(row.reserved),
      };
    };

    it("doesn't ask for rent again once the next cycle starts", async () => {
      await addBill("2027-01-01");
      const paid = await pay("2026-12-30", 1300);
      expect(await onPayday("2026-12-31")).toMatchObject({ status: "debited", outstanding: 0 });
      // Before this was fixed: "accrued", 1300 still needed and 3600 safe to save.
      expect(await onPayday("2027-01-01")).toEqual({
        status: "debited",
        outstanding: 0,
        safe: 4900,
        reserved: 0,
      });
      const data = await getCurrentCycleData(tenantId, day("2027-01-02"));
      expect(data!.committed[0].matchedTransactionId).toBe(paid.id);
      // February's still has to be saved for.
      expect(await onPayday("2027-01-20")).toMatchObject({ status: "accrued", outstanding: 650 });
    });

    it("still asks for this week after last week was paid late", async () => {
      await addBill("2026-12-31", 50, "weekly");
      for (const date of ["2026-12-19", "2026-12-26", "2027-01-02"]) await pay(date, 50);
      // January 2 was for December 31, so the 7th and the 14th are both to come.
      expect(await onPayday("2027-01-03")).toMatchObject({ status: "upcoming", outstanding: 100 });
    });

    it("carries over a bill settled by hand too", async () => {
      const bill = await addBill("2027-01-03");
      await getCurrentCycleData(tenantId, day("2026-12-31"));
      const cycle = await prisma.payCycle.findFirstOrThrow({
        where: { tenantId, startDate: day("2026-12-18") },
      });
      await prisma.committedSettlement.create({
        data: {
          tenantId,
          recurringExpenseId: bill.id,
          cycleId: cycle.id,
          method: "e-transfer",
          createdAt: day("2026-12-31"),
        },
      });
      expect(await onPayday("2027-01-01")).toMatchObject({ status: "debited", outstanding: 0 });
    });

    it("counts one early payment once, not for every week", async () => {
      await addBill("2027-01-01", 50, "weekly");
      // Due December 18 and 25 as well.
      for (const date of ["2026-12-18", "2026-12-25", "2026-12-31"]) await pay(date, 50);
      expect(await onPayday("2027-01-01")).toMatchObject({ status: "upcoming", outstanding: 50 });
    });

    it("doesn't take a small purchase at the same place for the bill", async () => {
      await addBill("2027-01-02", 28);
      await pay("2026-12-30", 3);
      expect(await onPayday("2027-01-01")).toMatchObject({ status: "upcoming", outstanding: 28 });
    });

    it("works for someone paid once a month who always pays early", async () => {
      await prisma.userSettings.update({
        where: { tenantId },
        data: { payFrequency: "monthly", payDays: [1], payWeekendRule: "none" },
      });
      await addBill("2027-01-01");
      for (const date of ["2026-11-30", "2026-12-31"]) await pay(date, 1300);
      expect(await onPayday("2026-12-15")).toMatchObject({ status: "debited", outstanding: 0 });
      expect(await onPayday("2027-01-01")).toMatchObject({ status: "debited", outstanding: 0 });
      expect(await onPayday("2027-02-01")).toMatchObject({ status: "accrued", outstanding: 1300 });
    });

    it("leaves it out of what was still unpaid when that cycle ended", async () => {
      await addBill("2027-01-05");
      await pay("2026-12-30", 1300);
      await prisma.balanceSnapshot.create({
        data: {
          tenantId,
          accountId: account.id,
          currentBalance: 3000,
          capturedAt: day("2027-01-14"),
          raw: {},
        },
      });
      await getCurrentCycleData(tenantId, day("2027-01-02"));
      await closeOverdueCycles(tenantId, day("2027-01-20"));
      const cycle = await prisma.payCycle.findFirstOrThrow({
        where: { tenantId, startDate: day("2027-01-01") },
      });
      expect(Number(cycle.carryover)).toBe(3000);
    });

    it("agrees with Planning and the calculator", async () => {
      await addBill("2027-01-04");
      await pay("2026-12-30", 1300);
      for (const date of ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-03"]) {
        const now = new Date(`${date}T17:00:00Z`);
        const { forecast } = await getPlanData(tenantId, now);
        const bills = forecast.events.filter((e) => e.kind === "bill").map((e) => e.date);
        expect([date, bills[0]]).toEqual([date, "2027-02-04"]);
        const { variables } = await getCalculatorData(tenantId, now);
        expect(variables.find((v) => v.id === "bills:next-30")?.value).toBe(0);
        expect((await onPayday(date)).outstanding).toBe(0);
      }
    });

    it("keeps a bill in the calculator until it's paid and gone from the balance", async () => {
      const due30 = async () =>
        (await getCalculatorData(tenantId, new Date("2026-12-28T17:00:00Z"))).variables.find(
          (v) => v.id === "bills:next-30"
        )?.value;
      await addBill("2026-12-30");
      expect(await due30()).toBe(1300);
      const tx = await pay("2026-12-28", 1300);
      expect(await due30()).toBe(0);
      await prisma.plaidTransaction.update({ where: { id: tx.id }, data: { pending: true } });
      expect(await due30()).toBe(1300);
    });
  });

  it("keeps deleted starter rules deleted, and savings notes as savings", async () => {
    await seedCycleDefaultsForTenant(tenantId);
    await prisma.savingsDestination.deleteMany({ where: { tenantId } });
    await seedCycleDefaultsForTenant(tenantId);
    expect(await prisma.savingsDestination.count({ where: { tenantId } })).toBe(0);

    const account = await linkAccount("depository", 1000);
    const note = await prisma.plaidTransaction.create({
      data: {
        tenantId,
        itemId: account.itemId,
        accountId: account.id,
        plaidTransactionId: `${tenantId}-note`,
        name: "Moved to savings",
        amount: 100,
        date: day("2026-06-10"),
        txnType: "savings",
        source: "manual_sweep",
        raw: {},
      },
    });
    await reclassifyTenant(tenantId);
    expect(
      (await prisma.plaidTransaction.findUniqueOrThrow({ where: { id: note.id } })).txnType
    ).toBe("savings");
  });
});
