// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import { afterAll, describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";
import { takeNextBank } from "./daily-sync";

const run = `turns-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const HOUR = 3_600_000;

describe.skipIf(!process.env.TEST_DATABASE_URL)("whose turn it is in the daily sync", () => {
  afterAll(() => prisma.$disconnect());

  it("takes each bank once, longest ago first, and none that's disconnected or busy", async () => {
    const since = new Date();
    const ago = (hours: number) => new Date(since.getTime() - hours * HOUR);
    const rollBack = new Error("only a test");

    // Other test files have banks in here too, so nothing of this is kept.
    const work = prisma.$transaction(async (db) => {
      const [one, two] = await Promise.all(
        ["one", "two"].map((name) =>
          db.tenant.create({ data: { slug: `${run}-${name}`, name, kind: "PERSONAL" } })
        )
      );
      const bank = (tenantId: string, name: string, data: object) =>
        db.plaidItem.create({
          data: { tenantId, plaidItemId: `${run}-${name}`, accessTokenEncrypted: "x", ...data },
        });
      const yesterday = await bank(one.id, "yesterday", { scheduledSyncAt: ago(24) });
      const never = await bank(one.id, "never", {});
      const longAgo = await bank(two.id, "longAgo", { scheduledSyncAt: ago(48) });
      await bank(two.id, "gone", { status: "DISCONNECTED" });
      await bank(two.id, "today", { scheduledSyncAt: new Date(since.getTime() + 1000) });

      const mine = new Set([one.id, two.id]);
      const others = await db.tenant.findMany({ select: { id: true } });
      const busy = others.map(({ id }) => id).filter((id) => !mine.has(id));

      expect((await takeNextBank(since, [...busy, one.id], db))?.id).toBe(longAgo.id);
      expect((await takeNextBank(since, busy, db))?.id).toBe(never.id);
      expect((await takeNextBank(since, busy, db))?.id).toBe(yesterday.id);
      expect(await takeNextBank(since, busy, db)).toBeNull();
      throw rollBack;
    });
    await expect(work).rejects.toBe(rollBack);
  });
});
