// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import { globSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  process.env.APP_URL = "https://finance.example.test";
  process.env.PASSKEY_DOMAIN = "finance.example.test";
  process.env.TOKEN_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef";
  process.env.AUTH_SECRET = "only-for-tests-only-for-tests-only-for-tests";
  process.env.CRON_SECRET = "only-for-tests";
  return url;
});

/** Who the sign-in library says is there. auth.integration.test.ts covers the library itself. */
const library = vi.hoisted(() => ({ getSession: vi.fn(), signOut: vi.fn() }));
vi.mock("@/lib/auth/auth", () => ({ getAuth: () => ({ api: library }) }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: () => {},
}));

import { prisma } from "@/lib/prisma";
import { EVENT_VERSION } from "@/lib/telemetry/contract/events";

import {
  fingerprint,
  privateTables,
  readStructure,
  type Rows,
  type Structure,
} from "./fill-tables";
import {
  couple,
  deleteEveryone,
  leaks,
  partner,
  personWithEverything,
  stranger,
  type Person,
} from "./people";

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
type Case = {
  /** Reaches for something of the owner's by its id. Anyone else has to be refused. */
  reach?: (own: (table: string, column?: string) => string) => {
    params?: Record<string, string>;
    query?: Record<string, string>;
    body?: unknown;
  };
  query?: Record<string, string>;
  body?: unknown;
  /** What someone else may hear instead of 404, and why. */
  elsewhere?: { status: number; why: string };
  /** When the owner's own request doesn't simply succeed: what they get here, and why. */
  owner?: { status: number; why: string };
  /** The answer holds the owner's data, so the search for leaks has something to find. */
  shows?: true;
};

/** Routes with nothing personal behind them, or their own kind of key. */
const NOT_PERSONAL: Record<string, string> = {
  "api/admin/experiments/[id]": "for staff; checked below",
  "api/admin/team": "for staff; checked below",
  "api/admin/team/[grantId]": "for staff; checked below",
  "api/admin/team/invite": "for staff; checked below",
  "api/auth/[...all]": "the sign-in library, behind an allow-list (auth.integration.test.ts)",
  "api/auth/recover": "for people who can't sign in; needs a recovery code",
  "api/auth/setup": "for people who can't sign in; needs a setup link",
  "api/health/live": "says only that the app is up",
  "api/health/ready": "says only that the database is up",
  "api/jobs/demo-seed": "needs CRON_SECRET; checked below",
  "api/jobs/notifications": "needs CRON_SECRET; checked below",
  "api/jobs/plaid-sync": "needs CRON_SECRET; checked below",
  "api/jobs/snaptrade-sync": "needs CRON_SECRET; checked below",
  "api/metrics": "needs METRICS_TOKEN, and holds only counts",
  "api/webhooks/plaid": "needs Plaid's signature (webhook.test.ts)",
};

const byId = (table: string, param = "id"): Pick<Case, "reach"> => ({
  reach: (own) => ({ params: { [param]: own(table) } }),
});
const changing = (table: string, body: unknown, param = "id"): Case => ({
  reach: (own) => ({ params: { [param]: own(table) }, body }),
});
/** Deleting says "done" even when there was nothing to delete, so it doesn't reveal which ids exist. */
const QUIET = { status: 200, why: "deleting something that isn't there counts as done" };

const NO_BANK = { status: 500, why: "there is no bank to ask in a test" };
const NO_BROKER = { status: 500, why: "there is no broker to ask in a test" };
const OWNER_ONLY = { status: 403, why: "the one brokerage login is the app owner's" };

const CASES: Record<string, Partial<Record<Method, Case>>> = {
  "api/assistant/chat": {
    POST: {
      body: { messages: [{ role: "user", content: "How much do I have?" }] },
      owner: { status: 503, why: "there is no model to ask in a test" },
    },
  },
  "api/auth/activity": { GET: {}, POST: {} },
  "api/auth/fresh": { GET: {} },
  "api/auth/passkeys/[id]": {
    PATCH: changing("Passkey", { name: "Phone" }),
    DELETE: {
      ...byId("Passkey"),
      owner: { status: 409, why: "it's their last one" },
    },
  },
  "api/auth/recovery-code": { POST: {} },
  "api/cycles/discovery": {
    GET: {},
    POST: {
      body: { key: "k", name: "Rent", amount: 9, frequency: "monthly", merchantPattern: "RENT" },
    },
    DELETE: {
      body: { key: "k", name: "Rent", amount: 9, frequency: "monthly", merchantPattern: "RENT" },
    },
  },
  "api/cycles/settlements": {
    GET: {
      reach: (own) => ({ query: { recurringExpenseId: own("RecurringExpense") } }),
      shows: true,
    },
    POST: {
      reach: (own) => ({
        body: {
          recurringExpenseId: own("RecurringExpense"),
          transactionId: own("PlaidTransaction"),
        },
      }),
    },
    DELETE: {
      reach: (own) => ({ body: { recurringExpenseId: own("RecurringExpense") } }),
      elsewhere: QUIET,
    },
  },
  "api/cycles/sweep": { POST: { body: { amount: 5 } }, PATCH: { body: {} } },
  "api/habits": { PUT: { body: { on: true } }, DELETE: {} },
  "api/habits/events": { POST: { body: { kind: "PORTFOLIO_CHECK" } } },
  "api/habits/export": { GET: { shows: true } },
  "api/habits/notes": {
    POST: {
      body: { action: "BUY", symbol: null, reason: "Why", sureness: "VERY", reviewInMonths: 3 },
    },
  },
  "api/habits/notes/[id]": {
    PATCH: changing("DecisionNote", { verdict: "RIGHT", lesson: "" }),
    DELETE: byId("DecisionNote"),
  },
  "api/insights/dismiss": { POST: { body: { key: "k" } }, DELETE: { body: { key: "k" } } },
  "api/notifications/devices": {
    POST: {
      body: {
        endpoint: "https://fcm.googleapis.com/fcm/send/isolation-test",
        p256dh: "B".repeat(87),
        auth: "A".repeat(22),
      },
    },
    DELETE: { reach: (own) => ({ body: { id: own("PushDevice") } }), elsewhere: QUIET },
  },
  "api/notifications/settings": { PATCH: { body: { bank: false } } },
  "api/notifications/test": {
    POST: {
      reach: (own) => ({ body: { endpoint: own("PushDevice", "endpoint") } }),
      owner: { status: 502, why: "a made-up browser can't be reached" },
    },
  },
  "api/plaid/accounts/[accountId]/track": {
    POST: changing("PlaidAccount", { tracked: false }, "accountId"),
  },
  "api/plaid/exchange-public-token": { POST: { body: { public_token: "x" }, owner: NO_BANK } },
  "api/plaid/items/[itemId]": { DELETE: byId("PlaidItem", "itemId") },
  "api/plaid/items/[itemId]/balance": { POST: { ...byId("PlaidItem", "itemId"), owner: NO_BANK } },
  "api/plaid/items/[itemId]/recurring": { POST: byId("PlaidItem", "itemId") },
  "api/plaid/items/[itemId]/sync": { POST: { ...byId("PlaidItem", "itemId"), owner: NO_BANK } },
  "api/plaid/items/[itemId]/update-link-token": {
    POST: { ...byId("PlaidItem", "itemId"), owner: NO_BANK },
  },
  "api/plaid/link-token": { POST: { owner: NO_BANK } },
  "api/search": { GET: { query: { q: "PlaidTransaction" }, shows: true } },
  "api/settings/account": { DELETE: { body: { confirm: "delete" } } },
  "api/settings/backup": { GET: { shows: true } },
  "api/settings/budgets": { POST: { body: { categoryPrimary: "TRAVEL", amount: 5 } } },
  "api/settings/budgets/[id]": {
    PATCH: changing("Budget", { amount: 5 }),
    DELETE: { ...byId("Budget"), elsewhere: QUIET },
  },
  "api/settings/calendar": { PATCH: { body: { action: "setItem", key: "k", hidden: true } } },
  "api/settings/categories": { POST: { body: { name: "Camping" } } },
  "api/settings/categories/[id]": {
    PATCH: changing("CustomCategory", { name: "Camping" }),
    DELETE: byId("CustomCategory"),
  },
  "api/settings/category-rules/[id]": { DELETE: byId("CategoryRule") },
  "api/settings/debts": {
    POST: {
      reach: (own) => ({
        body: { accountId: own("PlaidAccount"), name: "Card", aprPct: 20, minPayment: 10 },
      }),
    },
  },
  "api/settings/debts/[id]": {
    PATCH: changing("Debt", { aprPct: 5 }),
    DELETE: { ...byId("Debt"), elsewhere: QUIET },
  },
  "api/settings/income-sources": { POST: { body: { label: "Job", matchPattern: "JOB" } } },
  "api/settings/income-sources/[id]": {
    PATCH: changing("IncomeSource", { label: "Job" }),
    DELETE: { ...byId("IncomeSource"), elsewhere: QUIET },
  },
  "api/settings/plan": { PATCH: { body: { currentAge: 30 } } },
  "api/settings/recurring-expenses": {
    POST: { body: { name: "Rent", amount: 9, frequency: "monthly" } },
  },
  "api/settings/recurring-expenses/[id]": {
    PATCH: changing("RecurringExpense", { amount: 9 }),
    DELETE: { ...byId("RecurringExpense"), elsewhere: QUIET },
  },
  "api/settings/savings-destinations": { POST: { body: { accountName: "A", matchPattern: "A" } } },
  "api/settings/savings-destinations/[id]": {
    PATCH: changing("SavingsDestination", { accountName: "A" }),
    DELETE: { ...byId("SavingsDestination"), elsewhere: QUIET },
  },
  "api/settings/savings-goals": {
    POST: {
      reach: (own) => ({
        body: { name: "Trip", targetAmount: 9, savingsDestinationId: own("SavingsDestination") },
      }),
      elsewhere: { status: 400, why: "the same as for a destination that doesn't exist" },
    },
  },
  "api/settings/savings-goals/[id]": {
    PATCH: changing("SavingsGoal", { name: "Trip" }),
    DELETE: { ...byId("SavingsGoal"), elsewhere: QUIET },
  },
  "api/settings/sessions": { DELETE: {} },
  "api/settings/settlement-patterns": { POST: { body: { label: "A", matchPattern: "A" } } },
  "api/settings/settlement-patterns/[id]": {
    PATCH: changing("SettlementPattern", { label: "A" }),
    DELETE: { ...byId("SettlementPattern"), elsewhere: QUIET },
  },
  "api/settings/setup": { POST: { body: { finished: true } } },
  "api/settings/user-settings": { PATCH: { body: { sweepBuffer: 5 } } },
  "api/settings/workspace": { DELETE: {} },
  "api/snaptrade/accounts/[accountId]/track": {
    POST: changing("SnapTradeAccount", { tracked: false }, "accountId"),
  },
  "api/snaptrade/connections/[connectionId]": {
    DELETE: { ...byId("SnapTradeConnection", "connectionId"), owner: NO_BROKER },
  },
  "api/snaptrade/connections/[connectionId]/refresh": {
    POST: { ...byId("SnapTradeConnection", "connectionId"), owner: NO_BROKER },
  },
  "api/snaptrade/login": { POST: { owner: OWNER_ONLY } },
  "api/snaptrade/logos/[logoId]": {
    GET: {
      reach: (own) => ({ params: { logoId: own("SnapTradePosition", "logoId") } }),
      shows: true,
    },
  },
  "api/snaptrade/sync": { POST: { owner: OWNER_ONLY } },
  "api/symbols/search": { GET: { query: { q: "SHOP" } } },
  "api/telemetry": {
    GET: {},
    POST: { body: { v: EVENT_VERSION, device: "desktop", sentAt: 1, events: [{}] } },
    DELETE: {},
  },
  "api/telemetry/consent": { PUT: { body: { enabled: true, source: "settings" } } },
  "api/telemetry/export": { GET: { shows: true } },
  "api/telemetry/tips": { DELETE: {} },
  "api/transactions/[id]/category": {
    GET: { ...byId("PlaidTransaction"), shows: true },
    PUT: changing("PlaidTransaction", { category: "TRAVEL", everywhere: true }),
  },
  "api/transactions/export": { GET: { shows: true } },
  "api/valafi/company/[ticker]": { GET: {} },
  "api/valafi/company/[ticker]/impact": { GET: {} },
  "api/valafi/feed": { GET: {} },
  "api/valafi/path/[a]/[b]": { GET: {} },
  "api/valafi/portfolio": { GET: {}, POST: {} },
  "api/valafi/portfolio/alerts": { GET: {} },
  "api/valafi/portfolio/changes": { GET: {} },
  "api/valafi/portfolio/exposure": { GET: {} },
  "api/valafi/portfolio/simulate": { POST: { body: { ticker: "SHOP" } } },
  "api/valafi/usage": { GET: {} },
  "api/watchlist": {
    POST: {
      body: { symbol: "SHOP" },
      owner: { status: 404, why: "there are no prices to look up in a test" },
    },
  },
  "api/watchlist/[symbol]": {
    DELETE: { reach: (own) => ({ params: { symbol: own("WatchlistItem", "symbol") } }) },
  },
};

const APP = path.resolve(__dirname, "../../app");
const files = globSync("**/route.ts", { cwd: APP }).map((file) => path.dirname(file));
const load = (route: string): Promise<Record<string, unknown>> =>
  import(/* @vite-ignore */ path.join(APP, route, "route.ts"));
const METHODS: Method[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

const ownedBy =
  (rows: Rows) =>
  (table: string, column = "id") => {
    const value = rows.get(table)?.[column];
    if (typeof value !== "string") throw new Error(`${table} has no ${column} to reach for`);
    return value;
  };

/** Sends one request the way a browser would, as whoever is signed in. */
async function send(
  route: string,
  method: Method,
  { reach, query, body }: Case,
  rows: Rows,
  signedIn: Person["signedIn"] | null,
  headers: Record<string, string> = {}
) {
  library.getSession.mockResolvedValue(signedIn);
  const target = reach?.(ownedBy(rows));
  const url = new URL(`https://finance.example.test/${route}`);
  for (const [key, value] of Object.entries({ ...query, ...target?.query })) {
    url.searchParams.set(key, value);
  }
  const sent = target?.body ?? body;
  const request = new Request(url, {
    method,
    headers: { "x-forwarded-for": `test-${Math.random()}`, ...headers },
    body: sent === undefined ? undefined : JSON.stringify(sent),
  });
  const filler = Object.fromEntries(
    [...route.matchAll(/\[([^\]]+)\]/g)].map(([, name]) => [name, "SHOP"])
  );
  const handler = (await load(route))[method] as (r: Request, c: unknown) => Promise<Response>;
  try {
    const response = await handler(request, {
      params: Promise.resolve({ ...filler, ...target?.params }),
    });
    return { status: response.status, text: await response.text() };
  } catch (error) {
    // What the framework makes of an error it wasn't expecting.
    return { status: 500, text: String(error) };
  }
}

const listed = Object.entries(CASES).flatMap(([route, methods]) =>
  Object.entries(methods).map(([method, test]) => [`${method} /${route}`, route, method, test])
) as [string, string, Method, Case][];

it("knows every route there is, and every method", async () => {
  const expected = files.sort();
  expect([...Object.keys(CASES), ...Object.keys(NOT_PERSONAL)].sort()).toEqual(expected);
  for (const route of Object.keys(CASES)) {
    const handlers = await load(route);
    const methods = METHODS.filter((method) => method in handlers);
    expect(Object.keys(CASES[route]).sort(), route).toEqual(methods.sort());
  }
}, 60_000);

describe.skipIf(!databaseUrl)("one person's data, asked for by another", () => {
  let structure: Structure;
  let anna: Person;
  let before: Record<string, string>;

  beforeAll(async () => {
    vi.stubEnv("ADMIN_EMAILS", "owner@isolation.test");
    structure = await readStructure();
    anna = await personWithEverything(structure);
    before = await fingerprint(structure, anna.rows);
  }, 60_000);

  afterEach(() => vi.clearAllMocks());

  afterAll(async () => {
    await deleteEveryone();
    vi.unstubAllEnvs();
    await prisma.$disconnect();
  });

  it("covers every table that leads to a person or a workspace", () => {
    expect(structure.order.length).toBeGreaterThan(40);
    expect(structure.order).toEqual(
      expect.arrayContaining(["PlaidTransaction", "Passkey", "DecisionNote", "SnapTradePosition"])
    );
  });

  it.each(Object.keys(NOT_PERSONAL).filter((route) => /^api\/(admin|jobs)/.test(route)))(
    "refuses anyone without the right role or secret at /%s",
    async (route) => {
      // Anywhere but on the demo, reseeding it does nothing, whoever asks.
      if (route.endsWith("demo-seed")) vi.stubEnv("DEPLOYMENT_MODE", "demo");
      const handlers = await load(route);
      for (const method of METHODS.filter((name) => name in handlers)) {
        for (const person of [null, await stranger(), anna.signedIn]) {
          const { status, text } = await send(route, method, {}, anna.rows, person, {
            authorization: "Bearer a guess",
          });
          expect([401, 404], `${method} ${text.slice(0, 200)}`).toContain(status);
        }
      }
      vi.stubEnv("DEPLOYMENT_MODE", "private");
    }
  );

  it.each(listed)("%s", async (_name, route, method, test) => {
    const nobody = await send(route, method, test, anna.rows, null);
    expect([401, 403, 404], `nobody got ${nobody.status}`).toContain(nobody.status);
    expect(leaks(anna, nobody.text)).toEqual([]);

    // First as Anna on her own copy: a request that fails for everyone would prove nothing.
    const other = await personWithEverything(structure, "olga");
    const own = await send(route, method, test, other.rows, other.signedIn);
    const ownAnswer = `${own.status}: ${own.text.slice(0, 300)}`;
    if (test.owner) expect(own.status, ownAnswer).toBe(test.owner.status);
    else expect(own.status, ownAnswer).toBeLessThan(300);
    if (test.shows) expect(leaks(other, own.text)).not.toEqual([]);

    const ben = await send(route, method, test, anna.rows, await stranger());
    if (test.reach) {
      expect(ben.status, ben.text.slice(0, 300)).toBe(test.elsewhere?.status ?? 404);
    }
    expect(leaks(anna, ben.text)).toEqual([]);
    expect(leaks(other, ben.text)).toEqual([]);

    const after = await fingerprint(structure, anna.rows);
    const earlier = before;
    before = after;
    expect(after).toEqual(earlier);
  });

  describe("between partners, who share a workspace but not everything", () => {
    /** What stays one person's own there. */
    const PRIVATE: [string, Method][] = [
      ["api/auth/passkeys/[id]", "PATCH"],
      ["api/auth/passkeys/[id]", "DELETE"],
      ["api/auth/recovery-code", "POST"],
      ["api/habits", "PUT"],
      ["api/habits", "DELETE"],
      ["api/habits/events", "POST"],
      ["api/habits/export", "GET"],
      ["api/habits/notes", "POST"],
      ["api/habits/notes/[id]", "PATCH"],
      ["api/habits/notes/[id]", "DELETE"],
      ["api/notifications/devices", "POST"],
      ["api/notifications/devices", "DELETE"],
      ["api/notifications/settings", "PATCH"],
      ["api/notifications/test", "POST"],
      ["api/settings/account", "DELETE"],
      ["api/settings/backup", "GET"],
      ["api/settings/sessions", "DELETE"],
      ["api/telemetry", "GET"],
      ["api/telemetry", "DELETE"],
      ["api/telemetry/consent", "PUT"],
      ["api/telemetry/export", "GET"],
      ["api/telemetry/tips", "DELETE"],
    ];

    it.each(PRIVATE)("/%s %s", async (route, method) => {
      vi.stubEnv("ADMIN_EMAILS", `${couple.anna},${couple.paul}`);
      vi.stubEnv("OWNER_EMAIL", couple.anna);
      const tables = privateTables(structure);
      const [hers, his] = [await partner(structure, "anna"), await partner(structure, "paul")];
      try {
        const earlier = await fingerprint(structure, hers.rows, tables);
        const test = CASES[route][method]!;
        const { status, text } = await send(route, method, test, hers.rows, his.signedIn);
        if (test.reach) expect(status).toBe(test.elsewhere?.status ?? 404);
        else expect(status, text.slice(0, 300)).toBeLessThan(300);
        expect(leaks(hers, text)).toEqual([]);
        expect(await fingerprint(structure, hers.rows, tables)).toEqual(earlier);
      } finally {
        await prisma.user.deleteMany({ where: { email: { in: Object.values(couple) } } });
        vi.stubEnv("ADMIN_EMAILS", "owner@isolation.test");
      }
    });
  });
});
