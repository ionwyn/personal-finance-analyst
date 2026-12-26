// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  return url;
});

import { getCurrentCycleData } from "@/lib/cycles/getCurrentCycle";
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
});
