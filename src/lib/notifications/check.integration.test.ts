// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  process.env.APP_URL = "https://finance.example.test";
  process.env.PLAID_VERIFY_WEBHOOKS = "false";
  return url;
});
const afterwards = vi.hoisted(() => [] as (() => Promise<unknown>)[]);
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (work: () => Promise<unknown>) => afterwards.push(work),
}));

import { POST as webhook } from "@/app/api/webhooks/plaid/route";
import { prisma } from "@/lib/prisma";
import { getUserTenant } from "@/lib/tenant";
import { isNews, notifyWorkspace, pruneSentNotifications } from "./check";
import { addDevice, MAX_DEVICES, noteTimeZone, saveChoices } from "./devices";
import { SoftwareBrowser } from "./software-browser";

const run = `notify-${randomBytes(6).toString("hex")}`;
const DAY_MS = 86_400_000;
/** Noon in Toronto. */
const noon = new Date("2026-12-27T17:00:00Z");
const daysLater = (days: number) => new Date(noon.getTime() + days * DAY_MS);
const date = (iso: string) => new Date(`${iso}T00:00:00Z`);
let made = 0;

const push = vi.fn();

/** Someone with a workspace, a bank and notifications on in one browser. */
async function person() {
  const name = `${run}-${++made}`;
  const email = `${name}@${run}.test`;
  await prisma.accessGrant.create({ data: { email, role: "MEMBER", invitedBy: "test" } });
  const { id: userId } = await prisma.user.create({ data: { email } });
  const { id: tenantId } = (await getUserTenant(userId))!;
  const bank = await prisma.plaidItem.create({
    data: {
      tenantId,
      plaidItemId: name,
      institutionName: "Maple Bank",
      accessTokenEncrypted: "x",
      lastSyncAt: noon,
    },
  });
  const account = await prisma.plaidAccount.create({
    data: {
      tenantId,
      itemId: bank.id,
      plaidAccountId: name,
      name: "Chequing",
      type: "depository",
      subtype: "checking",
      currentBalance: 5000,
    },
  });
  const browser = new SoftwareBrowser();
  await addDevice(userId, browser.address, { userAgent: null, timeZone: "America/Toronto" });

  let charges = 0;
  return {
    userId,
    tenantId,
    email,
    bank,
    account,
    browser,
    breakBank: (errorCode = "ITEM_LOGIN_REQUIRED") =>
      prisma.plaidItem.update({ where: { id: bank.id }, data: { status: "ERROR", errorCode } }),
    fixBank: (lastSyncAt: Date) =>
      prisma.plaidItem.update({
        where: { id: bank.id },
        data: { status: "IDLE", errorCode: null, lastSyncAt },
      }),
    charge: (pending = false) =>
      prisma.plaidTransaction.create({
        data: {
          tenantId,
          itemId: bank.id,
          accountId: account.id,
          plaidTransactionId: `${name}-${++charges}`,
          date: date("2026-12-22"),
          name: "Bistro",
          amount: 64.2,
          categoryPrimary: "FOOD_AND_DRINK",
          pending,
          raw: {},
        },
      }),
    /** What they were told by a check at this moment. */
    async told(now = noon) {
      push.mockClear();
      await notifyWorkspace(tenantId, now);
      return push.mock.calls
        .filter(([url]) => url === browser.address.endpoint)
        .map(([, request]) => browser.read(request.body).title);
    },
  };
}

describe.skipIf(!databaseUrl)("telling people what's new", () => {
  beforeEach(() => {
    // Without an owner, nobody may use the app.
    vi.stubEnv("ADMIN_EMAILS", `owner@${run}.test`);
    vi.stubEnv("PUSH_PRIVATE_KEY", Buffer.alloc(32, 9).toString("base64"));
    vi.stubGlobal(
      "fetch",
      push.mockReset().mockImplementation(async () => new Response())
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  afterAll(async () => {
    const users = await prisma.user.findMany({ where: { email: { endsWith: `${run}.test` } } });
    await prisma.tenant.deleteMany({ where: { id: { in: users.map((u) => u.tenantId!) } } });
    await prisma.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
    await prisma.accessGrant.deleteMany({ where: { email: { endsWith: `${run}.test` } } });
    await prisma.$disconnect();
  });

  it("says nothing when all is well, and once when a bank breaks", async () => {
    const { told, breakBank, fixBank } = await person();
    expect(await told()).toEqual([]);

    await breakBank();
    expect(await told()).toEqual(["A bank needs you to sign in again"]);
    expect(await told()).toEqual([]);
    // However long it takes them, as long as it's looked at every day.
    for (const day of [4, 8, 12]) expect(await told(daysLater(day))).toEqual([]);

    await fixBank(daysLater(13));
    await breakBank();
    expect(await told(daysLater(13))).toEqual(["A bank needs you to sign in again"]);
  });

  it("warns once before a bank stops, and again only if it does", async () => {
    const { userId, tenantId, bank, told, breakBank } = await person();
    const stops = (disconnectsAt: Date | null) =>
      prisma.plaidItem.update({ where: { id: bank.id }, data: { disconnectsAt } });
    await stops(daysLater(7));
    expect(await told()).toEqual(["A bank will stop updating soon"]);
    for (const day of [1, 2]) expect(await told(daysLater(day))).toEqual([]);
    await breakBank();
    expect(await told(daysLater(7))).toEqual(["A bank needs you to sign in again"]);

    // Months later. They've seen it on the dashboard and dismissed it there.
    const [next, later] = [daysLater(90), daysLater(97)];
    await prisma.plaidItem.update({
      where: { id: bank.id },
      data: { status: "IDLE", errorCode: null, lastSyncAt: next, disconnectsAt: later },
    });
    const key = `sync_ending:${bank.id}:${later.toISOString().slice(0, 10)}`;
    await prisma.insightDismissal.create({ data: { tenantId, key } });
    expect(await told(next)).toEqual([]);
    await prisma.insightDismissal.deleteMany({ where: { tenantId } });
    await saveChoices(userId, { bank: false });
    expect(await told(next)).toEqual([]);
    // The only one left on, and with the name and the day.
    const only = { bank: true, lowBalance: false, doubleCharge: false, showDetails: true };
    await saveChoices(userId, only);
    expect(await told(next)).toEqual(["Maple Bank will stop updating around Apr 3"]);

    await prisma.sentNotification.deleteMany({ where: { userId } });
    await stops(null);
    expect(await told(next)).toEqual([]);
  });

  it("tells about a double charge once both are final, and about running out", async () => {
    const { told, charge, account } = await person();
    await charge();
    const second = await charge(true);
    expect(await told()).toEqual([]);

    await prisma.plaidTransaction.update({ where: { id: second.id }, data: { pending: false } });
    expect(await told()).toEqual(["You may have been charged twice"]);

    await prisma.plaidAccount.update({ where: { id: account.id }, data: { currentBalance: -5 } });
    expect(await told()).toEqual(["Your chequing could run out"]);
    expect(await told()).toEqual([]);
  });

  it("names the bank only for someone who asked for it, and leaves out what they turned off", async () => {
    const { userId, told, breakBank, charge } = await person();
    await breakBank();
    await charge();
    await charge();
    await saveChoices(userId, { showDetails: true, doubleCharge: false });
    expect(await told()).toEqual(["Maple Bank needs you to sign in again"]);
  });

  it("waits for the morning where the person is", async () => {
    const { userId, told, breakBank } = await person();
    await breakBank();
    // 3 am in Toronto, and 9 am in Berlin.
    const night = new Date("2026-12-28T08:00:00Z");
    expect(await told(night)).toEqual([]);
    expect(await prisma.sentNotification.count({ where: { userId } })).toBe(0);
    await noteTimeZone(userId, "Europe/Berlin");
    expect(await told(night)).toEqual(["A bank needs you to sign in again"]);
  });

  it("tries again after a failure, and forgets a browser that's gone", async () => {
    const { userId, told, breakBank } = await person();
    await breakBank();
    push.mockImplementationOnce(async () => new Response(null, { status: 503 }));
    await told();
    expect(await prisma.sentNotification.count({ where: { userId } })).toBe(0);
    expect(await told()).toEqual(["A bank needs you to sign in again"]);

    await prisma.sentNotification.deleteMany({ where: { userId } });
    push.mockImplementationOnce(async () => new Response(null, { status: 410 }));
    await told();
    expect(await prisma.pushDevice.count({ where: { userId } })).toBe(0);
    expect(await told()).toEqual([]);
  });

  it("tells nobody without access, and nobody about someone else's workspace", async () => {
    const [ann, ben] = [await person(), await person()];
    await ann.breakBank();
    expect(await ben.told()).toEqual([]);
    push.mockClear();
    // Ben's saved link says he belongs with Ann, the way it can after a change of role.
    await prisma.user.update({ where: { id: ben.userId }, data: { tenantId: ann.tenantId } });
    await notifyWorkspace(ann.tenantId, noon);
    expect(push.mock.calls.map(([url]) => url)).toEqual([ann.browser.address.endpoint]);

    await prisma.sentNotification.deleteMany({ where: { userId: ann.userId } });
    await prisma.accessGrant.deleteMany({ where: { email: ann.email } });
    expect(await ann.told()).toEqual([]);
  });

  it("does nothing while the app has no key for it", async () => {
    const { told, breakBank } = await person();
    await breakBank();
    vi.stubEnv("PUSH_PRIVATE_KEY", "");
    expect(await told()).toEqual([]);
  });

  it("lets one of several checks at once have the news, and has it again after a quiet week", async () => {
    const { userId } = await person();
    const ask = (now: Date) =>
      Promise.all(Array.from({ length: 5 }, () => isNews(userId, "low-balance", now)));
    expect((await ask(noon)).filter(Boolean)).toHaveLength(1);
    expect((await ask(daysLater(6))).filter(Boolean)).toHaveLength(0);
    expect((await ask(daysLater(12))).filter(Boolean)).toHaveLength(0);
    expect((await ask(daysLater(20))).filter(Boolean)).toHaveLength(1);
  });

  it("forgets old news, but not what's still so", async () => {
    const { userId } = await person();
    const old = new Date("2001-01-01T00:00:00Z");
    await isNews(userId, "old", old);
    await isNews(userId, "recent", new Date("2001-01-20T00:00:00Z"));
    await pruneSentNotifications(new Date("2001-02-05T00:00:00Z"));
    const left = await prisma.sentNotification.findMany({ where: { userId } });
    expect(left.map(({ key }) => key)).toEqual(["recent"]);
  });

  it("belongs to whoever turned it on last in a browser, and stops at twenty browsers", async () => {
    const [ann, ben] = [await person(), await person()];
    const from = { userAgent: null, timeZone: undefined };
    await addDevice(ben.userId, ann.browser.address, from);
    expect(await prisma.pushDevice.count({ where: { userId: ann.userId } })).toBe(0);

    await prisma.pushDevice.createMany({
      data: Array.from({ length: MAX_DEVICES }, () => ({
        userId: ann.userId,
        ...new SoftwareBrowser().address,
      })),
    });
    expect(await addDevice(ann.userId, new SoftwareBrowser().address, from)).toBe(false);
  });

  it("tells people right after Plaid says that a bank needs them", async () => {
    // Checked when Plaid's message comes in, so it has to be daytime for them now.
    vi.useFakeTimers({ now: noon, toFake: ["Date"] });
    const { bank, browser } = await person();
    const plaidSays = async (webhook_code: string, more: object) => {
      push.mockClear();
      const { status } = await webhook(
        new Request("https://finance.example.test/api/webhooks/plaid", {
          method: "POST",
          headers: { "x-forwarded-for": `test-${randomBytes(4).toString("hex")}` },
          body: JSON.stringify({
            webhook_type: "ITEM",
            webhook_code,
            item_id: bank.plaidItemId,
            ...more,
          }),
        })
      );
      expect(status).toBe(200);
      for (const work of afterwards.splice(0)) await work();
      return push.mock.calls.map(([, request]) => browser.read(request.body).title);
    };
    const warning = { disconnect_time: daysLater(7).toISOString() };
    expect(await plaidSays("PENDING_DISCONNECT", warning)).toEqual([
      "A bank will stop updating soon",
    ]);
    // Plaid can send the same message twice.
    expect(await plaidSays("PENDING_DISCONNECT", warning)).toEqual([]);

    const error = (error_code: string) => plaidSays("ERROR", { error: { error_code } });
    // Often over by the next sync, so it can wait.
    expect(await error("INTERNAL_SERVER_ERROR")).toEqual([]);
    expect(await error("ITEM_LOGIN_REQUIRED")).toEqual(["A bank needs you to sign in again"]);
    expect(await error("ITEM_LOGIN_REQUIRED")).toEqual([]);
  });
});
