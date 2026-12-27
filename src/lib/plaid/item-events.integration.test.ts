// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  process.env.TOKEN_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef";
  process.env.PLAID_ENV = "production";
  process.env.PLAID_WEBHOOK_URL = "https://example.test/api/webhooks/plaid";
  return url;
});

const plaid = vi.hoisted(() => ({
  accountsGet: vi.fn(),
  accountsBalanceGet: vi.fn(),
  transactionsSync: vi.fn(),
}));
const signed = vi.hoisted(() => vi.fn(async () => true));
vi.mock("@/lib/plaid/client", () => ({ getPlaidClient: () => plaid, removePlaidItem: vi.fn() }));
vi.mock("@/lib/plaid/webhook", () => ({ verifyPlaidWebhook: signed }));
// Telling people about it comes after the answer. check.integration.test.ts covers that.
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: () => {},
}));

import { POST } from "@/app/api/webhooks/plaid/route";
import { bankSignedInAgain } from "@/lib/plaid/item-events";
import { syncPlaidItem } from "@/lib/plaid/sync";
import { prisma } from "@/lib/prisma";
import { encryptToken } from "@/lib/security/token-crypto";

describe.skipIf(!databaseUrl)("what Plaid says about a bank", () => {
  let tenantId: string;
  let itemId: string;
  let run: string;
  let token: string;

  const account = (name: string) => ({
    account_id: `${run}-${name}`,
    name,
    official_name: null,
    type: "depository",
    subtype: "checking",
    mask: "0000",
    balances: { available: 100, current: 100, limit: null, iso_currency_code: "CAD" },
  });
  const bankHas = (...names: string[]) => {
    const accounts = names.map(account);
    plaid.accountsGet.mockResolvedValue({ data: { accounts } });
    plaid.accountsBalanceGet.mockResolvedValue({ data: { accounts } });
  };
  const item = () => prisma.plaidItem.findUniqueOrThrow({ where: { id: itemId } });
  const update = (data: object) => prisma.plaidItem.update({ where: { id: itemId }, data });
  const plaidSays = async (webhook_code: string, more: object = {}) => {
    const response = await POST(
      new Request("https://example.test/api/webhooks/plaid", {
        method: "POST",
        body: JSON.stringify({ webhook_type: "ITEM", webhook_code, item_id: run, ...more }),
      })
    );
    return response.status;
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    run = `events-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    tenantId = (await prisma.tenant.create({ data: { slug: run, name: run, kind: "PERSONAL" } }))
      .id;
    token = encryptToken(`token-${run}`);
    itemId = (
      await prisma.plaidItem.create({
        data: { tenantId, plaidItemId: run, accessTokenEncrypted: token },
      })
    ).id;
    bankHas("Chequing");
    plaid.transactionsSync.mockResolvedValue({
      data: { added: [], modified: [], removed: [], next_cursor: "c", has_more: false },
    });
  });
  afterEach(async () => {
    await prisma.plaidRevocation.deleteMany({ where: { accessTokenEncrypted: token } });
    await prisma.tenant.delete({ where: { id: tenantId } });
  });
  afterAll(() => prisma.$disconnect());

  it("remembers when the bank will stop, until someone signs in again", async () => {
    expect(await plaidSays("PENDING_DISCONNECT", { disconnect_time: "2027-01-04T10:00:00Z" })).toBe(
      200
    );
    expect(await item()).toMatchObject({
      status: "IDLE",
      disconnectsAt: new Date("2027-01-04T10:00:00Z"),
    });

    // Plaid may leave the day out. Its warnings come about a week ahead.
    await plaidSays("PENDING_EXPIRATION");
    const days = ((await item()).disconnectsAt!.getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThan(7.1);

    await bankSignedInAgain(itemId);
    expect((await item()).disconnectsAt).toBeNull();
  });

  it("drops a warning whose day has passed when the bank still works", async () => {
    await update({ disconnectsAt: new Date(Date.now() + 86_400_000) });
    await syncPlaidItem(itemId, "MANUAL");
    expect((await item()).disconnectsAt).not.toBeNull();

    await update({ disconnectsAt: new Date(Date.now() - 86_400_000) });
    await syncPlaidItem(itemId, "MANUAL");
    expect((await item()).disconnectsAt).toBeNull();
  });

  it("marks a bank that needs a new sign-in, but leaves a running sync alone", async () => {
    await plaidSays("ERROR", { error: { error_code: "ITEM_LOGIN_REQUIRED" } });
    expect(await item()).toMatchObject({ status: "ERROR", errorCode: "ITEM_LOGIN_REQUIRED" });

    await update({ status: "SYNCING", errorCode: null });
    await plaidSays("ERROR", { error: { error_code: "ITEM_LOGIN_REQUIRED" } });
    expect(await item()).toMatchObject({ status: "SYNCING", errorCode: null });
  });

  it("carries on when the sign-in was repaired somewhere else", async () => {
    await update({
      status: "ERROR",
      errorCode: "ITEM_LOGIN_REQUIRED",
      disconnectsAt: new Date("2027-01-04"),
    });
    await plaidSays("LOGIN_REPAIRED");
    expect(await item()).toMatchObject({ status: "IDLE", errorCode: null, disconnectsAt: null });
    expect(plaid.transactionsSync).toHaveBeenCalledOnce();
  });

  it("adds the accounts someone chose and stops counting the ones they left out", async () => {
    await bankSignedInAgain(itemId);
    await plaidSays("NEW_ACCOUNTS_AVAILABLE");
    expect((await item()).newAccountsAt).not.toBeNull();

    bankHas("Savings");
    await bankSignedInAgain(itemId);
    expect((await item()).newAccountsAt).toBeNull();
    const accounts = await prisma.plaidAccount.findMany({
      where: { itemId },
      orderBy: { name: "asc" },
      select: { name: true, tracked: true },
    });
    expect(accounts).toEqual([
      { name: "Chequing", tracked: false },
      { name: "Savings", tracked: true },
    ]);
  });

  it("keeps the history when the bank takes the permission back, and lets go of its token", async () => {
    await bankSignedInAgain(itemId);
    const other = await prisma.plaidItem.create({
      data: { tenantId, plaidItemId: `${run}-other`, accessTokenEncrypted: encryptToken("other") },
    });
    await plaidSays("USER_PERMISSION_REVOKED");
    expect(await item()).toMatchObject({ status: "DISCONNECTED", accessTokenEncrypted: "" });
    expect(await prisma.plaidAccount.count({ where: { itemId } })).toBe(1);
    expect(await prisma.plaidRevocation.count({ where: { accessTokenEncrypted: token } })).toBe(1);
    // Only that bank.
    expect(await prisma.plaidItem.findUniqueOrThrow({ where: { id: other.id } })).toMatchObject({
      status: "IDLE",
    });

    // Late messages about it change nothing.
    await plaidSays("PENDING_DISCONNECT");
    await plaidSays("ERROR", { error: { error_code: "X" } });
    await plaidSays("LOGIN_REPAIRED");
    expect(await item()).toMatchObject({ status: "DISCONNECTED", disconnectsAt: null });
    expect(plaid.transactionsSync).not.toHaveBeenCalled();
  });

  it("listens only to Plaid, and only about banks it knows", async () => {
    signed.mockResolvedValueOnce(false);
    expect(await plaidSays("NEW_ACCOUNTS_AVAILABLE")).toBe(401);
    expect(await plaidSays("NEW_ACCOUNTS_AVAILABLE", { item_id: "someone-else" })).toBe(200);
    expect(await plaidSays("SOMETHING_NEW")).toBe(200);
    expect((await item()).newAccountsAt).toBeNull();
  });
});
