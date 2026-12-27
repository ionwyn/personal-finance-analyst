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
  itemPublicTokenExchange: vi.fn(),
  accountsGet: vi.fn(),
  accountsBalanceGet: vi.fn(),
  transactionsSync: vi.fn(),
}));
vi.mock("@/lib/plaid/client", () => ({ getPlaidClient: () => plaid, removePlaidItem: vi.fn() }));
vi.mock("@/lib/plaid/institution", () => ({ fetchAndCacheInstitutionLogo: vi.fn() }));

import { alignPayCycles } from "@/lib/cycles/generate";
import { disconnectBanks } from "@/lib/plaid/disconnect";
import { exchangeAndStorePlaidItem } from "@/lib/plaid/items";
import { syncPlaidItem } from "@/lib/plaid/sync";
import { prisma } from "@/lib/prisma";

const account = (id: string, mask: string) => ({
  account_id: id,
  name: `Account ${mask}`,
  official_name: null,
  type: "depository",
  subtype: "checking",
  mask,
  balances: { available: 100, current: 100, limit: null, iso_currency_code: "CAD" },
});
const transaction = (id: string, accountId: string, date: string) => ({
  transaction_id: id,
  account_id: accountId,
  name: "Coffee",
  amount: 5,
  date,
  pending: false,
  payment_channel: "in store",
});

describe.skipIf(!databaseUrl)("linking a disconnected bank again", () => {
  let tenantId: string;
  let run: string;

  beforeEach(async () => {
    run = `relink-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    tenantId = (await prisma.tenant.create({ data: { slug: run, name: run, kind: "PERSONAL" } }))
      .id;
  });
  afterEach(async () => {
    await prisma.tenant.delete({ where: { id: tenantId } });
  });
  afterAll(() => prisma.$disconnect());

  /** What Plaid answers for the connection called `name`. */
  function plaidHas(name: string, masks: string[]) {
    const accounts = masks.map((mask) => account(`${run}-${name}-${mask}`, mask));
    plaid.itemPublicTokenExchange.mockResolvedValue({
      data: { item_id: `${run}-${name}`, access_token: `token-${name}` },
    });
    plaid.accountsGet.mockResolvedValue({ data: { accounts } });
    plaid.accountsBalanceGet.mockResolvedValue({ data: { accounts } });
  }
  function plaidSends(name: string, mask: string, dates: string[]) {
    plaid.transactionsSync.mockResolvedValueOnce({
      data: {
        added: dates.map((date) =>
          transaction(`${run}-${name}-${mask}-${date}`, `${run}-${name}-${mask}`, date)
        ),
        modified: [],
        removed: [],
        next_cursor: `cursor-${dates[0]}`,
        has_more: false,
        request_id: "test",
      },
    });
  }
  const link = () =>
    exchangeAndStorePlaidItem({ tenantId, publicToken: "public", institutionId: "ins_1" });
  const dates = async () =>
    (await prisma.plaidTransaction.findMany({ where: { tenantId }, orderBy: { date: "asc" } })).map(
      (row) => row.date.toISOString().slice(0, 10)
    );

  it("carries on where it left off and counts nothing twice", async () => {
    plaidHas("first", ["1111", "2222"]);
    plaidSends("first", "1111", ["2024-01-10", "2026-01-10", "2026-05-10"]);
    const before = await link();
    const accounts = await prisma.plaidAccount.findMany({ where: { tenantId } });
    const kept = accounts.find(({ mask }) => mask === "1111")!;

    await prisma.$transaction((tx) => disconnectBanks(tx, tenantId));
    // A sync that was already waiting its turn must not wake it up.
    await syncPlaidItem(before.id, "WEBHOOK");
    expect(await prisma.plaidItem.findFirst({ where: { tenantId } })).toMatchObject({
      status: "DISCONNECTED",
    });

    // This time only one account is shared, and the bank sends recent months first.
    plaidHas("second", ["1111"]);
    plaidSends("second", "1111", ["2026-05-10", "2026-06-10"]);
    const after = await link();
    expect(after.id).toBe(before.id);
    expect(await dates()).toEqual(["2024-01-10", "2026-01-10", "2026-05-10", "2026-06-10"]);

    // Older history follows later. What's older still is no longer sent, and stays.
    plaidSends("second", "1111", ["2026-01-10"]);
    await syncPlaidItem(after.id, "WEBHOOK");
    expect(await dates()).toEqual(["2024-01-10", "2026-01-10", "2026-05-10", "2026-06-10"]);

    const now = await prisma.plaidAccount.findMany({ where: { tenantId } });
    expect(now).toHaveLength(2);
    expect(now.find(({ id }) => id === kept.id)).toMatchObject({
      plaidAccountId: `${run}-second-1111`,
      tracked: true,
    });
    expect(now.find(({ mask }) => mask === "2222")?.tracked).toBe(false);
  });

  it("loses nothing when someone changes their payday while a sync runs", async () => {
    plaidHas("busy", ["1111"]);
    plaidSends("busy", "1111", []);
    const item = await link();
    const days = Array.from({ length: 100 }, (_, i) =>
      new Date(Date.UTC(2026, 0, 1 + i * 3)).toISOString().slice(0, 10)
    );
    plaidSends("busy", "1111", days);

    let syncing = true;
    const sync = syncPlaidItem(item.id, "MANUAL").finally(() => (syncing = false));
    let redraws = 0;
    while (syncing) {
      await prisma.userSettings.update({
        where: { tenantId },
        data: { payFrequency: redraws % 2 ? "weekly" : "monthly", payDays: [15] },
      });
      await alignPayCycles(tenantId);
      redraws += 1;
      // Far quicker than anyone could, but not so quick that a save never gets a turn.
      await new Promise((resolve) => setTimeout(resolve, 20));
    }

    expect((await sync).status).toBe("SUCCESS");
    expect(redraws).toBeGreaterThan(3);
    const saved = await prisma.plaidTransaction.findMany({
      where: { tenantId },
      include: { cycle: true },
    });
    expect(saved).toHaveLength(100);
    for (const { date, cycle } of saved) {
      expect(cycle && date >= cycle.startDate && date <= cycle.endDate).toBe(true);
    }
  }, 20_000);
});
