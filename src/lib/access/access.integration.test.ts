// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import type { Session, User } from "next-auth";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  return url;
});

const snaptrade = vi.hoisted(() => ({ client: vi.fn(), credentials: vi.fn() }));
vi.mock("@/lib/snaptrade/client", () => ({
  getSnapTradeClient: snaptrade.client,
  getSnapTradeCredentials: snaptrade.credentials,
}));

import { getAccessRole } from "@/lib/access/access";
import { getTeam, grantAccess, updateAccess, type Actor } from "@/lib/access/team";
import { getDashboardData } from "@/lib/analytics";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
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

/** What a page would get from getServerSession for this person right now. */
async function sessionFor(user: { id: string; email: string | null; name: string | null }) {
  const session = { user: { name: user.name, email: user.email }, expires: "" } as Session;
  return (await authOptions.callbacks!.session!({ session, user } as never)) as Session;
}
/** Signs in with a GitHub account holding these addresses. */
function signIn(
  user: Partial<User>,
  emails: Array<{ email: string; verified: boolean }> = [{ email: user.email!, verified: true }]
) {
  vi.stubGlobal("fetch", async () => Response.json(emails));
  return authOptions.callbacks!.signIn!({ user, account: { access_token: "test" } } as never);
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
    expect(session.user?.tenantId).not.toBe(shared!.id);
    expect(session.user?.tenantSlug).toBe(`user-${former.id}`);
  });

  it("lets a teammate in, then out on the next request", async () => {
    const user = await newUser("analyst");
    expect((await sessionFor(user)).user).toBeUndefined();
    expect(await signIn({ id: user.id, email: at("analyst") })).toBe(false);

    await grantAccess(owner, { email: at("Analyst").toUpperCase(), role: "ANALYST" });
    expect((await sessionFor(user)).user?.role).toBe("ANALYST");
    expect(await signIn({ id: user.id, email: at("analyst") })).toBe(true);

    await prisma.session.create({
      data: { userId: user.id, sessionToken: domain, expires: new Date(Date.now() + 60_000) },
    });
    expect(await updateAccess(owner, await grantId("analyst"), null)).toEqual({ ok: true });
    expect((await sessionFor(user)).user).toBeUndefined();
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(0);
    expect(await signIn({ id: user.id, email: at("analyst") })).toBe(false);
  });

  it("accepts only addresses GitHub has verified", async () => {
    await grantAccess(owner, { email: at("analyst"), role: "ANALYST" });
    for (const email of [at("analyst"), at("owner")]) {
      expect(await signIn({ id: "1", email }, [{ email, verified: false }])).toBe(false);
    }
    // The profile can name an address that isn't on the account's own list at all.
    expect(
      await signIn({ id: "1", email: at("owner") }, [{ email: at("stranger"), verified: true }])
    ).toBe(false);
  });

  it("saves the address that was let in when it isn't the main one", async () => {
    await grantAccess(owner, { email: at("work"), role: "ANALYST" });
    const user = await newUser("home");
    const allowed = await signIn({ id: user.id, email: at("home") }, [
      { email: at("home"), verified: true },
      { email: at("work"), verified: true },
    ]);
    expect(allowed).toBe(true);
    const saved = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect((await sessionFor(saved)).user).toMatchObject({ email: at("work"), role: "ANALYST" });
  });

  it("refuses everyone when the allowlist is empty, even with grants", async () => {
    await grantAccess(owner, { email: at("analyst"), role: "ANALYST" });
    vi.stubEnv("OWNER_EMAIL", "");
    vi.stubEnv("ADMIN_EMAILS", "");
    expect(await signIn({ id: "1", email: at("analyst") })).toBe("/signin?error=no-allowlist");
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
      hasSignedIn: false,
    });
    const actions = audit.filter((entry) => entry.targetEmail === at("analyst"));
    expect(actions.map((entry) => entry.action)).toEqual([
      "GRANTED",
      "REVOKED",
      "ROLE_CHANGED",
      "GRANTED",
    ]);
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
