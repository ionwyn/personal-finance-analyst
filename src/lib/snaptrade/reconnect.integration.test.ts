// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  process.env.APP_URL = "https://finance.example.test";
  return url;
});

const snapTrade = vi.hoisted(() => ({
  connections: {
    listBrokerageAuthorizations: vi.fn(),
    listBrokerageAuthorizationAccounts: vi.fn(),
    refreshBrokerageAuthorization: vi.fn(async () => ({ data: {} })),
  },
  accountInformation: {
    getAccountActivities: vi.fn(async () => ({ data: { data: [], pagination: { total: 0 } } })),
    getUserAccountBalance: vi.fn(async () => ({ data: [] })),
    getUserAccountPositions: vi.fn(async () => ({ data: [] })),
  },
}));
const portal = vi.hoisted(() => vi.fn(async () => ({ redirectURI: "https://portal.test" })));
const signedIn = vi.hoisted(() => ({ tenantId: "", isFresh: true }));
vi.mock("@/lib/snaptrade/client", () => ({
  getSnapTradeClient: () => snapTrade,
  getSnapTradeCredentials: () => ({ userId: "u", userSecret: "s" }),
  createSnapTradeConnectionPortal: portal,
}));
vi.mock("@/lib/snaptrade/brokerage-logos", () => ({ fetchAndCacheBrokerageLogos: vi.fn() }));
// The one brokerage login belongs to the workspace called "personal", which other tests use too.
vi.mock("@/lib/tenant", async (original) => ({
  ...(await original<typeof import("@/lib/tenant")>()),
  ownsBrokerageLogin: () => true,
  getUserTenant: async () => ({
    tenant: await prisma.tenant.findUniqueOrThrow({ where: { id: signedIn.tenantId } }),
  }),
}));
vi.mock("@/lib/session", async (original) => ({
  ...(await original<typeof import("@/lib/session")>()),
  getSession: async () => ({ user: { id: "u", email: "u@example.test" }, isFresh: true }),
}));

import { POST as login } from "@/app/api/snaptrade/login/route";
import { prisma } from "@/lib/prisma";
import { syncSnapTradeTenant } from "@/lib/snaptrade/sync";

describe.skipIf(!databaseUrl)("reconnecting a brokerage", () => {
  let run: string;
  let tenantId: string;

  const authorization = (name: string, disabled = false) => ({
    id: `${run}-${name}`,
    name,
    disabled,
    brokerage: { display_name: name },
  });
  const listed = (...authorizations: object[]) =>
    snapTrade.connections.listBrokerageAuthorizations.mockResolvedValue({ data: authorizations });
  const accountsArrive = () =>
    snapTrade.connections.listBrokerageAuthorizationAccounts.mockImplementation(
      async ({ authorizationId }: { authorizationId: string }) => ({
        data: [{ id: `${authorizationId}-tfsa`, name: "TFSA", institution_name: "Broker" }],
      })
    );
  const connection = (name: string) =>
    prisma.snapTradeConnection.findUniqueOrThrow({
      where: { snapTradeAuthorizationId: `${run}-${name}` },
      include: { accounts: true },
    });

  beforeEach(async () => {
    vi.clearAllMocks();
    run = `reconnect-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    tenantId = (await prisma.tenant.create({ data: { slug: run, name: run, kind: "PERSONAL" } }))
      .id;
    signedIn.tenantId = tenantId;
    accountsArrive();
  });
  afterEach(() => prisma.tenant.delete({ where: { id: tenantId } }));
  afterAll(() => prisma.$disconnect());

  it("updates again once SnapTrade says it works, with the same accounts", async () => {
    listed(authorization("One"));
    await syncSnapTradeTenant(tenantId);
    const before = await connection("One");
    expect(before).toMatchObject({ status: "IDLE", accounts: [{ name: "TFSA" }] });

    listed(authorization("One", true));
    await syncSnapTradeTenant(tenantId);
    expect(await connection("One")).toMatchObject({
      status: "DISABLED",
      accounts: [{ id: before.accounts[0].id }],
    });

    listed(authorization("One"));
    await syncSnapTradeTenant(tenantId);
    expect(await connection("One")).toMatchObject({
      status: "IDLE",
      disabled: false,
      accounts: [{ id: before.accounts[0].id }],
    });
  });

  it("keeps the accounts when SnapTrade has none to show yet", async () => {
    listed(authorization("One"));
    await syncSnapTradeTenant(tenantId);
    snapTrade.connections.listBrokerageAuthorizationAccounts.mockResolvedValue({ data: [] });
    await syncSnapTradeTenant(tenantId);
    expect((await connection("One")).accounts).toHaveLength(1);
  });

  it("updates the other brokerages when one fails", async () => {
    listed(authorization("Broken"), authorization("Fine"));
    snapTrade.connections.listBrokerageAuthorizationAccounts.mockImplementation(
      async ({ authorizationId }: { authorizationId: string }) => {
        if (authorizationId.endsWith("Broken")) throw new Error("no answer");
        return { data: [{ id: `${authorizationId}-rrsp`, name: "RRSP" }] };
      }
    );
    const result = await syncSnapTradeTenant(tenantId);
    expect(result.status).toBe("ERROR");
    expect(await connection("Broken")).toMatchObject({ status: "ERROR" });
    expect(await connection("Fine")).toMatchObject({
      status: "IDLE",
      accounts: [{ name: "RRSP" }],
    });
  });

  it("opens SnapTrade for one of someone's own brokerages, or for a new one", async () => {
    listed(authorization("One", true));
    await syncSnapTradeTenant(tenantId);
    const open = (body?: object) =>
      login(
        new Request("https://finance.example.test/api/snaptrade/login", {
          method: "POST",
          headers: { origin: "https://finance.example.test" },
          body: body && JSON.stringify(body),
        })
      );

    const { id } = await connection("One");
    expect((await open({ connectionId: id }))?.status).toBe(200);
    expect(portal).toHaveBeenLastCalledWith({ reconnectAuthorizationId: `${run}-One` });
    expect((await open())?.status).toBe(200);
    expect(portal).toHaveBeenLastCalledWith({});

    portal.mockClear();
    expect((await open({ connectionId: "someone-else" }))?.status).toBe(404);
    expect(portal).not.toHaveBeenCalled();

    portal.mockRejectedValueOnce(new Error("unknown authorization"));
    const refused = await open({ connectionId: id });
    expect(refused?.status).toBe(502);
    expect(await refused?.text()).not.toContain("unknown authorization");
  });
});
