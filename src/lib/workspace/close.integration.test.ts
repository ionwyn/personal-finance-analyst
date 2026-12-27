// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import { randomUUID } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  return url;
});

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  removePlaidItem: vi.fn(),
  removeBrokerage: vi.fn(),
}));
vi.mock("@/lib/session", () => ({ getSession: mocks.session }));
vi.mock("@/lib/plaid/client", () => ({
  getPlaidClient: vi.fn(),
  removePlaidItem: mocks.removePlaidItem,
}));
vi.mock("@/lib/snaptrade/client", () => ({
  getSnapTradeClient: () => ({
    connections: { removeBrokerageAuthorization: mocks.removeBrokerage },
  }),
  getSnapTradeCredentials: () => ({ userId: "u", userSecret: "s" }),
}));
vi.mock("@/lib/security/token-crypto", () => ({
  decryptToken: (value: string) => value,
  encryptToken: (value: string) => value,
}));

import { DELETE } from "@/app/api/settings/workspace/route";
import { endPlaidAccess } from "@/lib/plaid/disconnect";
import { prisma } from "@/lib/prisma";
import { removeSnapTradeConnection } from "@/lib/snaptrade/sync";
import { setConsent } from "@/lib/telemetry/consent";
import { closeWorkspace } from "@/lib/workspace/close";

const day = new Date("2026-01-05T00:00:00Z");

describe.skipIf(!databaseUrl)("deleting someone's data", () => {
  let run: string;
  let tenantId: string;
  const email = (name: string) => `${name}@${run}.test`;

  const newUser = (name: string) =>
    prisma.user.create({ data: { email: email(name), name, tenantId } });

  const linkBank = (name: string) =>
    prisma.plaidItem.create({
      data: {
        tenantId,
        plaidItemId: `${run}-${name}`,
        accessTokenEncrypted: `${run}-${name}-key`,
        institutionName: name,
        accounts: {
          create: {
            tenantId,
            plaidAccountId: `${run}-${name}-account`,
            name,
            type: "depository",
          },
        },
      },
    });

  /** A brokerage with one account, and one trade in the ledger with the record it came from. */
  async function linkBrokerage(name: string) {
    const connection = await prisma.snapTradeConnection.create({
      data: { tenantId, snapTradeAuthorizationId: `${run}-${name}`, brokerageName: name },
    });
    const account = await prisma.snapTradeAccount.create({
      data: { tenantId, connectionId: connection.id, snapTradeAccountId: `${run}-${name}`, name },
    });
    await addTrade(name, account.id);
    return connection;
  }

  const addTrade = (name: string, accountId: string | null) =>
    prisma.brokerLedgerEntry.create({
      data: {
        tenantId,
        accountId,
        accountExternalId: name,
        accountType: "TFSA",
        tradeDate: day,
        activityType: "Trade",
        units: 1,
        dedupeKey: `${run}-${name}`,
        sourceRecords: {
          create: { tenantId, accountId, provider: "SNAPTRADE", sourceKey: `${run}-${name}` },
        },
      },
    });

  const addPerformance = () =>
    prisma.portfolioPerformanceSummary.create({
      data: {
        tenantId,
        asOf: day,
        syncedValueCad: 1,
        syncedSecuritiesValueCad: 1,
        syncedCashCad: 0,
        terminalReconciled: true,
        resolvedSymbols: 1,
        lifetimeSymbols: 1,
        fxSource: "test",
        coverageIssues: [],
        points: { create: { tenantId, date: day, portfolio: 100 } },
      },
    });

  const ledger = async () =>
    (await prisma.brokerLedgerEntry.findMany({ where: { tenantId } }))
      .map((entry) => entry.accountExternalId)
      .sort();

  beforeEach(async () => {
    run = `close-${randomUUID().slice(0, 8)}`;
    vi.resetAllMocks();
    vi.stubEnv("OWNER_EMAIL", email("owner"));
    vi.stubEnv("ADMIN_EMAILS", `${email("owner")},${email("partner")}`);
    const tenant = await prisma.tenant.create({
      data: { slug: run, name: run, kind: "PERSONAL" },
    });
    tenantId = tenant.id;
  });

  afterEach(async () => {
    const users = await prisma.user.findMany({ where: { email: { endsWith: `@${run}.test` } } });
    const slugs = [run, ...users.map(({ id }) => `user-${id}`)];
    await prisma.user.deleteMany({ where: { id: { in: users.map(({ id }) => id) } } });
    await prisma.tenant.deleteMany({ where: { slug: { in: slugs } } });
    await prisma.accessGrant.deleteMany({ where: { email: { endsWith: `@${run}.test` } } });
    await prisma.accessAudit.deleteMany({ where: { targetEmail: { endsWith: `@${run}.test` } } });
    vi.unstubAllEnvs();
  });

  describe("unlinking a brokerage", () => {
    it("deletes its history and the performance figures, and leaves the other brokerage", async () => {
      const first = await linkBrokerage("first");
      await linkBrokerage("second");
      await addPerformance();

      await removeSnapTradeConnection({ tenantId, connectionId: first.id });

      expect(await ledger()).toEqual(["second"]);
      const sources = await prisma.brokerLedgerSourceRecord.findMany({ where: { tenantId } });
      expect(sources.map(({ sourceKey }) => sourceKey)).toEqual([`${run}-second`]);
      expect(await prisma.portfolioPerformancePoint.count({ where: { tenantId } })).toBe(0);
      expect(await prisma.portfolioPerformanceSummary.count({ where: { tenantId } })).toBe(0);
    });

    it("leaves nothing behind when it was the last one", async () => {
      const only = await linkBrokerage("only");
      await addTrade("closed account", null);

      await removeSnapTradeConnection({ tenantId, connectionId: only.id });

      expect(await ledger()).toEqual([]);
      expect(await prisma.brokerLedgerSourceRecord.count({ where: { tenantId } })).toBe(0);
    });

    it("keeps history it can't place while another brokerage is linked", async () => {
      const first = await linkBrokerage("first");
      await linkBrokerage("second");
      await addTrade("closed account", null);

      await removeSnapTradeConnection({ tenantId, connectionId: first.id });

      expect(await ledger()).toEqual(["closed account", "second"]);
    });

    it("deletes nothing when SnapTrade refuses", async () => {
      const only = await linkBrokerage("only");
      mocks.removeBrokerage.mockRejectedValue(new Error("down"));

      await expect(removeSnapTradeConnection({ tenantId, connectionId: only.id })).rejects.toThrow(
        "down"
      );
      expect(await ledger()).toEqual(["only"]);
    });
  });

  describe("closing a workspace", () => {
    it("has no table that would keep a workspace's or a person's rows", async () => {
      const kept = await prisma.$queryRaw<{ name: string }[]>`
        SELECT c.table_name || '.' || c.column_name AS name
        FROM information_schema.columns c
        JOIN information_schema.tables t USING (table_schema, table_name)
        WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'
          AND c.column_name IN ('tenantId', 'userId')
          AND NOT EXISTS (
            SELECT 1 FROM pg_constraint k
            JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = ANY (k.conkey)
            WHERE k.contype = 'f' AND k.confdeltype = 'c'
              AND k.conrelid = format('%I.%I', c.table_schema, c.table_name)::regclass
              AND a.attname = c.column_name)`;
      // People outlive a workspace they shared. The one closing it is deleted separately.
      expect(kept.map(({ name }) => name)).toEqual(["User.tenantId"]);
    });

    it("revokes every connection, then deletes the workspace and the person", async () => {
      const user = await newUser("member");
      const own = await prisma.tenant.create({
        data: { slug: `user-${user.id}`, name: "left behind", kind: "PERSONAL" },
      });
      await linkBank("bank");
      await linkBrokerage("broker");
      await addPerformance();
      await prisma.habitTracking.create({ data: { userId: user.id, since: day } });
      await prisma.accessGrant.create({
        data: { email: email("member"), role: "ANALYST", invitedBy: email("owner") },
      });

      expect(await closeWorkspace(user, { id: tenantId })).toEqual({ notRevoked: [] });

      expect(mocks.removePlaidItem).toHaveBeenCalledWith(`${run}-bank-key`);
      expect(mocks.removeBrokerage).toHaveBeenCalledWith(
        expect.objectContaining({ authorizationId: `${run}-broker` })
      );
      expect(await prisma.tenant.count({ where: { id: { in: [tenantId, own.id] } } })).toBe(0);
      expect(await prisma.user.count({ where: { id: user.id } })).toBe(0);
      expect(await prisma.plaidAccount.count({ where: { tenantId } })).toBe(0);
      expect(await ledger()).toEqual([]);

      const grant = await prisma.accessGrant.findUniqueOrThrow({
        where: { email: email("member") },
      });
      expect(grant.revokedAt).not.toBeNull();
      expect(
        await prisma.accessAudit.findFirst({ where: { targetEmail: email("member") } })
      ).toMatchObject({ action: "REVOKED", actorEmail: email("member"), fromRole: "ANALYST" });
    });

    it("still deletes everything when a bank can't be reached, and names it", async () => {
      const user = await newUser("member");
      await linkBank("Slow Bank");
      await linkBank("Good Bank");
      mocks.removePlaidItem.mockImplementation(async (key: string) => {
        if (key.includes("Slow")) throw new Error("down");
      });

      expect(await closeWorkspace(user, { id: tenantId })).toEqual({ notRevoked: ["Slow Bank"] });
      expect(await prisma.tenant.count({ where: { id: tenantId } })).toBe(0);

      // The key outlives the workspace, so that the daily job can try again.
      const waiting = { where: { accessTokenEncrypted: { startsWith: run } } };
      expect(await prisma.plaidRevocation.findMany(waiting)).toMatchObject([
        { accessTokenEncrypted: `${run}-Slow Bank-key` },
      ]);
      mocks.removePlaidItem.mockResolvedValue(undefined);
      await endPlaidAccess();
      expect(await prisma.plaidRevocation.count(waiting)).toBe(0);
    });

    it("says nothing about a bank that was already disconnected", async () => {
      const user = await newUser("member");
      const { id } = await linkBank("Old Bank");
      await prisma.plaidItem.update({
        where: { id },
        data: { status: "DISCONNECTED", accessTokenEncrypted: "" },
      });

      expect(await closeWorkspace(user, { id: tenantId })).toEqual({ notRevoked: [] });
      expect(mocks.removePlaidItem).not.toHaveBeenCalled();
    });

    it("keeps the partner's sign-in and habits, and erases everyone's usage records", async () => {
      const owner = await newUser("owner");
      const partner = await newUser("partner");
      const actors: string[] = [];
      for (const { id: userId } of [owner, partner]) {
        await setConsent(userId, true, "settings");
        const { actorId } = await prisma.telemetryIdentity.findUniqueOrThrow({ where: { userId } });
        actors.push(actorId);
        await prisma.usageEvent.create({
          data: { tenantId, actorId, sessionId: run, name: "page_view", path: "/app", props: {} },
        });
      }
      await prisma.habitTracking.create({ data: { userId: partner.id, since: day } });

      await closeWorkspace(owner, { id: tenantId });

      expect(await prisma.user.findUnique({ where: { id: partner.id } })).toMatchObject({
        tenantId: null,
      });
      expect(await prisma.habitTracking.count({ where: { userId: partner.id } })).toBe(1);
      expect(await prisma.usageEvent.count({ where: { actorId: { in: actors } } })).toBe(0);
      // The event platform still has to be told.
      const queued = { where: { actorId: { in: actors } } };
      expect(await prisma.telemetryErasure.count(queued)).toBe(2);
      await prisma.telemetryErasure.deleteMany(queued);
    });
  });

  describe("the route", () => {
    const close = async () => {
      const response = await DELETE(
        new Request("http://localhost:3000/api/settings/workspace", {
          method: "DELETE",
          headers: { origin: "http://localhost:3000", "x-forwarded-for": run },
        })
      );
      return response!;
    };
    const signInAs = (user: { id: string; email: string | null }, role: string, isFresh = true) =>
      mocks.session.mockResolvedValue({ id: "s", user: { ...user, role }, isFresh });

    beforeEach(() => {
      vi.stubEnv("APP_URL", "http://localhost:3000");
      vi.stubEnv("NEXTAUTH_URL", "http://localhost:3000");
    });

    it("lets only the owner close the shared workspace", async () => {
      const partner = await newUser("partner");
      signInAs(partner, "ADMIN");
      expect((await close()).status).toBe(403);
      expect(await prisma.user.count({ where: { id: partner.id } })).toBe(1);
    });

    it("asks for the passkey first, then closes someone's own workspace", async () => {
      const member = await newUser("member");
      signInAs(member, "MEMBER", false);
      const refused = await close();
      expect(refused.status).toBe(403);
      expect(await refused.json()).toMatchObject({ code: "PASSKEY_REQUIRED" });
      expect(await prisma.user.count({ where: { id: member.id } })).toBe(1);

      signInAs(member, "MEMBER");
      const closed = await close();
      expect(closed.status).toBe(200);
      expect(await closed.json()).toEqual({ notRevoked: [] });
      expect(await prisma.user.count({ where: { id: member.id } })).toBe(0);
      expect(await prisma.tenant.count({ where: { slug: `user-${member.id}` } })).toBe(0);
    });
  });
});
