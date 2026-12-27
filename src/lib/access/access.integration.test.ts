// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  process.env.APP_URL = "https://finance.example.test";
  process.env.PASSKEY_DOMAIN = "finance.example.test";
  process.env.TOKEN_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef";
  process.env.AUTH_SECRET = "only-for-tests-only-for-tests-only-for-tests";
  return url;
});

/** Who the sign-in library says is there. auth.integration.test.ts covers the library itself. */
const library = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth/auth", () => ({ getAuth: () => ({ api: library }) }));

const snaptrade = vi.hoisted(() => ({ client: vi.fn(), credentials: vi.fn() }));
vi.mock("@/lib/snaptrade/client", () => ({
  getSnapTradeClient: snaptrade.client,
  getSnapTradeCredentials: snaptrade.credentials,
}));

const plaid = vi.hoisted(() => ({ remove: vi.fn() }));
vi.mock("@/lib/plaid/client", () => ({ removePlaidItem: plaid.remove, getPlaidClient: vi.fn() }));

import { getAccessRole } from "@/lib/access/access";
import { deleteDeparted, deleteOwnAccount } from "@/lib/access/leaving";
import { createInvite, getTeam, grantAccess, updateAccess, type Actor } from "@/lib/access/team";
import { getDashboardData } from "@/lib/analytics";
import { createSetupLink, findTicketHolder } from "@/lib/auth/enrollment";
import { endPlaidAccess } from "@/lib/plaid/disconnect";
import { prisma } from "@/lib/prisma";
import { decryptToken, encryptToken } from "@/lib/security/token-crypto";
import { readSession } from "@/lib/session";
import { syncSnapTradeTenant } from "@/lib/snaptrade/sync";
import { getUserTenant, PERSONAL_TENANT_SLUG } from "@/lib/tenant";

const domain = `access-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.test`;
const at = (name: string) => `${name}@${domain}`;
const owner: Actor = { email: at("owner"), role: "OWNER" };
const admin: Actor = { email: at("admin"), role: "ADMIN" };

const newUser = (name: string, tenantId?: string) =>
  prisma.user.create({ data: { email: at(name), name, tenantId } });
const grantId = async (name: string) =>
  (await prisma.accessGrant.findUniqueOrThrow({ where: { email: at(name) } })).id;

/** What a page would get for this person right now, using a new sign-in. */
async function sessionFor(user: { id: string; email: string | null; name: string | null }) {
  const session = await prisma.authSession.create({
    data: {
      userId: user.id,
      token: `${domain}-${Math.random()}`,
      expiresAt: new Date(Date.now() + 60_000),
    },
  });
  library.getSession.mockResolvedValue({ session, user });
  return readSession(new Headers());
}

describe.skipIf(!databaseUrl)("access against a real database", () => {
  beforeEach(() => {
    vi.stubEnv("OWNER_EMAIL", at("owner"));
    vi.stubEnv("ADMIN_EMAILS", `${at("owner")},${at("partner")}`);
  });

  afterEach(async () => {
    const users = await prisma.user.findMany({ where: { email: { endsWith: domain } } });
    await prisma.user.deleteMany({ where: { id: { in: users.map((user) => user.id) } } });
    await prisma.tenant.deleteMany({ where: { slug: { in: users.map((u) => `user-${u.id}`) } } });
    await prisma.accessGrant.deleteMany({ where: { email: { endsWith: domain } } });
    await prisma.accessAudit.deleteMany({ where: { targetEmail: { endsWith: domain } } });
    // The shared workspace stays: other test files running at the same time use it.
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  afterAll(() => prisma.$disconnect());

  it("keeps the household together and gives everyone else an empty workspace", async () => {
    await grantAccess(owner, { email: at("analyst"), role: "ANALYST" });
    const [ownerUser, partner, analyst] = await Promise.all(
      ["owner", "partner", "analyst"].map((name) => newUser(name))
    );
    const shared = await getUserTenant(ownerUser.id);
    expect(shared?.slug).toBe(PERSONAL_TENANT_SLUG);
    expect((await getUserTenant(partner.id))?.id).toBe(shared?.id);

    const own = await getUserTenant(analyst.id);
    expect(own?.id).not.toBe(shared?.id);

    const slug = `item-${domain}`;
    const item = await prisma.plaidItem.create({
      data: { tenantId: shared!.id, plaidItemId: slug, accessTokenEncrypted: "test" },
    });
    try {
      expect((await getDashboardData(shared!.slug)).institutions.map((i) => i.id)).toContain(
        item.id
      );
      expect((await getDashboardData(own!.slug)).institutions).toEqual([]);
    } finally {
      await prisma.plaidItem.delete({ where: { id: item.id } });
    }
  });

  it("creates one workspace when several requests arrive together", async () => {
    await grantAccess(owner, { email: at("analyst"), role: "ANALYST" });
    const { id } = await newUser("analyst");
    const tenants = await Promise.all(Array.from({ length: 8 }, () => getUserTenant(id)));
    expect(new Set(tenants.map((tenant) => tenant?.id)).size).toBe(1);
  });

  it("moves someone out of the owner's workspace once they are only on the team", async () => {
    const shared = await getUserTenant((await newUser("owner")).id);
    const former = await newUser("former", shared!.id);
    await grantAccess(owner, { email: at("former"), role: "ANALYST" });

    const session = await sessionFor(former);
    expect(session?.user.tenantId).not.toBe(shared!.id);
    expect(session?.user.tenantSlug).toBe(`user-${former.id}`);
  });

  it("lets a teammate in, then out on the next request", async () => {
    const user = await newUser("analyst");
    expect(await sessionFor(user)).toBeNull();
    expect(await createSetupLink(at("analyst"))).toBeNull();

    await grantAccess(owner, { email: at("Analyst").toUpperCase(), role: "ANALYST" });
    expect((await sessionFor(user))?.user.role).toBe("ANALYST");
    expect(await createSetupLink(at("analyst"))).toMatchObject({ userId: user.id });

    expect(await updateAccess(owner, await grantId("analyst"), null)).toEqual({ ok: true });
    expect(await prisma.authSession.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.enrollmentTicket.count({ where: { userId: user.id } })).toBe(0);
    expect(await sessionFor(user)).toBeNull();
    // The refused session is gone too, so it can't work again if they are added back.
    expect(await prisma.authSession.count({ where: { userId: user.id } })).toBe(0);
    expect(await createSetupLink(at("analyst"))).toBeNull();
  });

  it("finds someone who used GitHub before, whatever the case of their address", async () => {
    const user = await newUser("Owner");
    const link = await createSetupLink(at("owner"));
    expect(link).toMatchObject({ userId: user.id, email: at("owner") });
    expect(link?.url).toMatch(/^https:\/\/finance\.example\.test\/setup#[\w-]{43}$/);
  });

  it("invites only people who have never used the app", async () => {
    await grantAccess(owner, { email: at("admin"), role: "ADMIN" });
    await grantAccess(admin, { email: at("new"), role: "MEMBER" });
    const refused = (reason: string) => ({ ok: false, reason });

    const invite = await createInvite(admin, at("New").toUpperCase());
    if (!invite.ok) throw new Error(invite.reason);
    const holder = await findTicketHolder(invite.url.split("#")[1]);
    expect(holder?.email).toBe(at("new"));
    const ticket = await prisma.enrollmentTicket.findUniqueOrThrow({
      where: { userId: holder!.id },
    });
    const hours = (ticket.expiresAt.getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(23.9);
    expect(hours).toBeLessThanOrEqual(24);
    expect((await getTeam()).audit).toContainEqual(
      expect.objectContaining({ action: "INVITED", targetEmail: at("new") })
    );

    // Once there's something of theirs to see, a link would let the admin see it.
    const own = await getUserTenant(holder!.id);
    const slug = `invite-${domain}`;
    await prisma.plaidItem.create({
      data: { tenantId: own!.id, plaidItemId: slug, accessTokenEncrypted: "test" },
    });
    expect(await createInvite(owner, at("new"))).toEqual(refused("has-data"));
    await prisma.plaidItem.delete({ where: { plaidItemId: slug } });
    await prisma.passkey.create({
      data: {
        userId: holder!.id,
        publicKey: "test",
        credentialID: slug,
        counter: 0,
        deviceType: "singleDevice",
        backedUp: false,
      },
    });
    expect(await createInvite(owner, at("new"))).toEqual(refused("has-passkey"));

    // The owner's partner shares the owner's finances, so that link is the owner's to make.
    expect(await createInvite(admin, at("partner"))).toEqual(refused("forbidden"));
    expect(await createInvite(owner, at("partner"))).toMatchObject({ ok: true });
    expect(await createInvite(admin, at("owner"))).toEqual(refused("forbidden"));
    expect(await createInvite(admin, at("admin"))).toEqual(refused("self"));
    expect(await createInvite(owner, at("stranger"))).toEqual(refused("not-found"));
  });

  it("refuses everyone when the allowlist is empty, even with grants", async () => {
    await grantAccess(owner, { email: at("analyst"), role: "ANALYST" });
    vi.stubEnv("OWNER_EMAIL", "");
    vi.stubEnv("ADMIN_EMAILS", "");
    expect(await getAccessRole(at("analyst"))).toBeNull();
    expect(await createSetupLink(at("analyst"))).toBeNull();
  });

  it("works out the owner only when there is no doubt", async () => {
    vi.stubEnv("OWNER_EMAIL", "");
    expect(await getAccessRole(at("owner"))).toBe("MEMBER");
    vi.stubEnv("ADMIN_EMAILS", at("owner"));
    expect(await getAccessRole(at("owner"))).toBe("OWNER");
  });

  it("stops an admin from reaching above their role", async () => {
    await grantAccess(owner, { email: at("admin"), role: "ADMIN" });
    await grantAccess(owner, { email: at("other-admin"), role: "ADMIN" });
    const forbidden = { ok: false, reason: "forbidden" };

    expect(await grantAccess(admin, { email: at("x"), role: "ADMIN" })).toEqual(forbidden);
    expect(await grantAccess(admin, { email: at("x"), role: "OWNER" })).toEqual(forbidden);
    expect(await updateAccess(admin, await grantId("other-admin"), "MEMBER")).toEqual(forbidden);
    expect(await updateAccess(admin, await grantId("other-admin"), null)).toEqual(forbidden);
    expect(await updateAccess(admin, await grantId("admin"), "OWNER")).toEqual({
      ok: false,
      reason: "self",
    });
    expect(await grantAccess(admin, { email: at("owner"), role: "MEMBER" })).toEqual({
      ok: false,
      reason: "owner",
    });

    expect(await grantAccess(admin, { email: at("x"), role: "ANALYST" })).toEqual({ ok: true });
    expect(await updateAccess(admin, await grantId("x"), "ADMIN")).toEqual(forbidden);
  });

  it("writes down every change and lets someone be added again", async () => {
    await grantAccess(owner, { email: at("analyst"), role: "ANALYST" });
    expect(await grantAccess(owner, { email: at("analyst"), role: "ADMIN" })).toEqual({
      ok: false,
      reason: "exists",
    });
    await updateAccess(owner, await grantId("analyst"), "MEMBER");
    await updateAccess(owner, await grantId("analyst"), null);
    await grantAccess(owner, { email: at("analyst"), role: "ANALYST" });

    const { members, audit } = await getTeam();
    expect(members.find((member) => member.email === at("analyst"))).toMatchObject({
      role: "ANALYST",
      sharesWorkspace: false,
      hasPasskey: false,
    });
    const actions = audit.filter((entry) => entry.targetEmail === at("analyst"));
    expect(actions.map((entry) => entry.action)).toEqual([
      "GRANTED",
      "REVOKED",
      "ROLE_CHANGED",
      "GRANTED",
    ]);
  });

  describe("leaving", () => {
    /** A teammate with a linked bank, a transaction and a note of their own. */
    async function settledIn(name: string) {
      await grantAccess(owner, { email: at(name), role: "MEMBER" });
      const user = await newUser(name);
      const tenant = (await getUserTenant(user.id))!;
      const id = `${name}-${domain}`;
      const item = await prisma.plaidItem.create({
        data: { tenantId: tenant.id, plaidItemId: id, accessTokenEncrypted: encryptToken(id) },
      });
      const account = await prisma.plaidAccount.create({
        data: {
          tenantId: tenant.id,
          itemId: item.id,
          plaidAccountId: id,
          name: "Chequing",
          type: "depository",
        },
      });
      await prisma.plaidTransaction.create({
        data: {
          tenantId: tenant.id,
          itemId: item.id,
          accountId: account.id,
          plaidTransactionId: id,
          name: "Coffee",
          amount: 5,
          date: new Date("2026-06-01"),
          raw: {},
        },
      });
      const { actorId } = await prisma.telemetryIdentity.create({
        data: { userId: user.id, enabled: true, policyVersion: 1 },
      });
      return { user, tenant, item, actorId, token: id };
    }
    const inDays = (days: number) => new Date(Date.now() + days * 86_400_000);
    const isThere = async (person: Awaited<ReturnType<typeof settledIn>>) => ({
      user: await prisma.user.count({ where: { id: person.user.id } }),
      tenant: await prisma.tenant.count({ where: { id: person.tenant.id } }),
      transactions: await prisma.plaidTransaction.count({ where: { tenantId: person.tenant.id } }),
    });
    const waiting = async (token: string) =>
      (await prisma.plaidRevocation.findMany()).filter(
        (row) => decryptToken(row.accessTokenEncrypted) === token
      ).length;

    beforeEach(() => {
      plaid.remove.mockReset().mockResolvedValue(undefined);
    });

    it("disconnects a removed person's banks now and deletes their data after 30 days", async () => {
      const person = await settledIn("leaver");
      await updateAccess(owner, await grantId("leaver"), null);

      expect(plaid.remove).toHaveBeenCalledWith(person.token);
      expect(await waiting(person.token)).toBe(0);
      const item = await prisma.plaidItem.findUniqueOrThrow({ where: { id: person.item.id } });
      expect(item).toMatchObject({ status: "DISCONNECTED", accessTokenEncrypted: "" });
      expect((await getTeam()).leaving.map(({ email }) => email)).toContain(at("leaver"));

      await deleteDeparted(inDays(29));
      expect(await isThere(person)).toEqual({ user: 1, tenant: 1, transactions: 1 });
      await deleteDeparted(inDays(31));
      expect(await isThere(person)).toEqual({ user: 0, tenant: 0, transactions: 0 });
      expect(await prisma.accessGrant.count({ where: { email: at("leaver") } })).toBe(0);
      expect(await prisma.telemetryErasure.count({ where: { actorId: person.actorId } })).toBe(1);
      expect((await getTeam()).audit).toContainEqual(
        expect.objectContaining({ action: "DATA_DELETED", targetEmail: at("leaver") })
      );
    });

    it("keeps everything when they're added back in time", async () => {
      const person = await settledIn("returner");
      await updateAccess(owner, await grantId("returner"), null);
      await grantAccess(owner, { email: at("returner"), role: "MEMBER" });
      await deleteDeparted(inDays(31));
      expect(await isThere(person)).toEqual({ user: 1, tenant: 1, transactions: 1 });
      expect((await getUserTenant(person.user.id))?.id).toBe(person.tenant.id);
    });

    it("keeps trying when Plaid can't be reached, and stops once the bank is gone", async () => {
      const person = await settledIn("unlucky");
      plaid.remove.mockRejectedValue(new Error("offline"));
      expect(await deleteOwnAccount({ id: person.user.id, email: at("unlucky") })).toBe(true);
      expect(await isThere(person)).toEqual({ user: 0, tenant: 0, transactions: 0 });
      expect(await waiting(person.token)).toBe(1);

      plaid.remove.mockRejectedValue({ response: { data: { error_code: "ITEM_NOT_FOUND" } } });
      await endPlaidAccess();
      expect(await waiting(person.token)).toBe(0);
    });

    it("never deletes the workspace that others share, nor the owner", async () => {
      const ownerUser = await newUser("owner");
      const partner = await newUser("partner");
      const shared = (await getUserTenant(ownerUser.id))!;
      await getUserTenant(partner.id);
      const token = `shared-${domain}`;
      const bank = await prisma.plaidItem.create({
        data: {
          tenantId: shared.id,
          plaidItemId: token,
          accessTokenEncrypted: encryptToken(token),
          createdById: partner.id,
        },
      });

      expect(await deleteOwnAccount({ id: ownerUser.id, email: at("Owner") })).toBe(false);
      expect(await deleteOwnAccount({ id: partner.id, email: at("partner") })).toBe(true);
      expect(await prisma.user.count({ where: { id: { in: [ownerUser.id, partner.id] } } })).toBe(
        1
      );
      expect(await prisma.tenant.count({ where: { id: shared.id } })).toBe(1);
      expect(plaid.remove).not.toHaveBeenCalledWith(token);
      // Deleting it is the clean-up, and shows it was still there.
      const { status } = await prisma.plaidItem.delete({ where: { id: bank.id } });
      expect(status).toBe("IDLE");
    });

    it("leaves someone alone whom ADMIN_EMAILS still lets in", async () => {
      const partner = await newUser("partner");
      await getUserTenant(partner.id);
      await grantAccess(owner, { email: at("partner"), role: "ANALYST" });
      await updateAccess(owner, await grantId("partner"), null);
      await deleteDeparted(inDays(31));
      expect(await prisma.user.count({ where: { id: partner.id } })).toBe(1);
      expect(await getAccessRole(at("partner"))).toBe("MEMBER");
    });
  });

  it("saves changes made at the same moment", async () => {
    const names = ["a", "b", "c", "d"];
    const results = await Promise.all(
      names.map((name) => grantAccess(owner, { email: at(name), role: "MEMBER" }))
    );
    expect(results).toEqual(names.map(() => ({ ok: true })));
  });

  it("never syncs the owner's brokerage into another workspace", async () => {
    await grantAccess(owner, { email: at("analyst"), role: "ANALYST" });
    const own = await getUserTenant((await newUser("analyst")).id);

    await expect(syncSnapTradeTenant(own!.id)).rejects.toThrow("SnapTrade sync refused");
    expect(snaptrade.client).not.toHaveBeenCalled();
    expect(snaptrade.credentials).not.toHaveBeenCalled();
    expect(await prisma.snapTradeSyncRun.count({ where: { tenantId: own!.id } })).toBe(0);
  });
});
