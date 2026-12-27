// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const APP = "https://finance.example.test";
const PASSKEY_DOMAIN = "passkeys.example.test";
const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  // Different hosts on purpose: this is how it looks after the app's address changes.
  process.env.APP_URL = "https://finance.example.test";
  process.env.PASSKEY_DOMAIN = "passkeys.example.test";
  process.env.AUTH_SECRET = "only-for-tests-only-for-tests-only-for-tests";
  return url;
});
/** What `headers()` returns in a route: the request being handled. */
const incoming = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => incoming.headers,
  cookies: async () => new Map(),
}));
/** What the app does once it has answered. */
const afterwards = vi.hoisted(() => [] as (() => Promise<unknown>)[]);
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (work: () => Promise<unknown>) => afterwards.push(work),
}));

import * as teamRoute from "@/app/api/admin/team/route";
import * as memberRoute from "@/app/api/admin/team/[grantId]/route";
import * as libraryRoute from "@/app/api/auth/[...all]/route";
import * as activityRoute from "@/app/api/auth/activity/route";
import * as freshRoute from "@/app/api/auth/fresh/route";
import * as passkeyRoute from "@/app/api/auth/passkeys/[id]/route";
import * as devicesRoute from "@/app/api/notifications/devices/route";
import * as recoverRoute from "@/app/api/auth/recover/route";
import * as recoveryCodeRoute from "@/app/api/auth/recovery-code/route";
import * as setupRoute from "@/app/api/auth/setup/route";
import * as habitsExportRoute from "@/app/api/habits/export/route";
import * as plaidItemRoute from "@/app/api/plaid/items/[itemId]/route";
import * as linkTokenRoute from "@/app/api/plaid/link-token/route";
import * as backupRoute from "@/app/api/settings/backup/route";
import * as sessionsRoute from "@/app/api/settings/sessions/route";
import * as connectionRoute from "@/app/api/snaptrade/connections/[connectionId]/route";
import * as brokerageLoginRoute from "@/app/api/snaptrade/login/route";
import * as transactionsExportRoute from "@/app/api/transactions/export/route";
import { grantAccess, updateAccess } from "@/lib/access/team";
import { createSetupLink } from "@/lib/auth/enrollment";
import { AUTH_EVENT_DAYS, pruneAuthRecords } from "@/lib/auth/events";
import { getSecurityOverview } from "@/lib/auth/overview";
import { SoftwarePasskey } from "@/lib/auth/software-passkey";
import { SoftwareBrowser } from "@/lib/notifications/software-browser";
import { prisma } from "@/lib/prisma";
import { readSession } from "@/lib/session";

const domain = `auth-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.test`;
const at = (name: string) => `${name}@${domain}`;
const HOUR_MS = 60 * 60_000;
const ago = (ms: number) => new Date(Date.now() - ms);

/** This run's own block of addresses, so an earlier run's failures don't count here. */
const network = `2001:db8:${(0x1000 + Math.floor(Math.random() * 0xefff)).toString(16)}`;

type Handler = (request: Request) => Promise<Response | undefined>;
let visitors = 0;

/** For routes with a part like [id] in their address. */
const withParams =
  <T>(
    handler: (request: Request, context: { params: Promise<T> }) => ReturnType<Handler>,
    params: T
  ): Handler =>
  (request) =>
    handler(request, { params: Promise.resolve(params) });

/** One browser: keeps its cookies, and has its own address for the rate limits. */
class Browser {
  readonly address = `${network}:${(++visitors).toString(16)}::1`;
  private readonly cookies = new Map<string, string>();

  get headers() {
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    return new Headers({ origin: APP, cookie, "x-forwarded-for": this.address });
  }

  async send(handler: Handler, method: string, path: string, body?: object) {
    const request = new Request(`${APP}/api/${path}`, {
      method,
      headers: { ...Object.fromEntries(this.headers), "content-type": "application/json" },
      body: body && JSON.stringify(body),
    });
    incoming.headers = request.headers;
    const response = (await handler(request))!;
    for (const cookie of response.headers.getSetCookie()) {
      const [pair, ...attributes] = cookie.split("; ");
      const [name, value] = [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)];
      if (value && !attributes.includes("Max-Age=0")) this.cookies.set(name, value);
      else this.cookies.delete(name);
    }
    return response;
  }

  library = (method: "GET" | "POST", path: string, body?: object) =>
    this.send(libraryRoute[method], method, `auth/${path}`, body);
  session = () => readSession(this.headers);
  cookie = (name: string) => this.cookies.get(name);
  setCookie = (name: string, value: string) => this.cookies.set(name, value);

  async openLink(url: string) {
    return this.send(setupRoute.POST, "POST", "auth/setup", { token: url.split("#")[1] });
  }

  async register(passkey: SoftwarePasskey, options: { verifyUser?: boolean } = {}) {
    const asked = await this.library("GET", "passkey/generate-register-options");
    if (!asked.ok) return asked;
    const response = passkey.create(await asked.json(), { origin: APP, ...options });
    const createSession = !(await this.session());
    return this.library("POST", "passkey/verify-registration", { response, createSession });
  }

  async signIn(passkey: SoftwarePasskey, options: { origin?: string; verifyUser?: boolean } = {}) {
    const asked = await this.library("GET", "passkey/generate-authenticate-options");
    const response = passkey.get(await asked.json(), { origin: APP, ...options });
    return this.library("POST", "passkey/verify-authentication", { response });
  }

  recover = (code: string) => this.send(recoverRoute.POST, "POST", "auth/recover", { code });
  makeCode = () => this.send(recoveryCodeRoute.POST, "POST", "auth/recovery-code");
  turnOnNotifications = (phone: SoftwareBrowser) =>
    this.send(devicesRoute.POST, "POST", "notifications/devices", phone.address);
  touch = () => this.send(activityRoute.POST, "POST", "auth/activity");
  removePasskey = (id: string) =>
    this.send(withParams(passkeyRoute.DELETE, { id }), "DELETE", `auth/passkeys/${id}`);
  renamePasskey = (id: string, name: string) =>
    this.send(withParams(passkeyRoute.PATCH, { id }), "PATCH", `auth/passkeys/${id}`, { name });
}

/** Someone who has opened their setup link and made a passkey. */
async function newMember(name = "owner") {
  const link = (await createSetupLink(at(name)))!;
  const browser = new Browser();
  const passkey = new SoftwarePasskey();
  expect((await browser.openLink(link.url)).status).toBe(200);
  expect((await browser.register(passkey)).status).toBe(200);
  return { browser, passkey, userId: link.userId };
}

const sessionsOf = (userId: string) => prisma.authSession.count({ where: { userId } });
const passkeysOf = (userId: string) =>
  prisma.passkey.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
const changeSession = (userId: string, data: Record<string, Date>) =>
  prisma.authSession.updateMany({ where: { userId }, data });
const eventsOf = async (userId: string) =>
  (await prisma.authEvent.findMany({ where: { userId }, orderBy: { createdAt: "asc" } })).map(
    (event) => event.type
  );

describe.skipIf(!databaseUrl)("passkeys against a real database", () => {
  beforeEach(() => {
    vi.stubEnv("OWNER_EMAIL", at("owner"));
    vi.stubEnv("ADMIN_EMAILS", at("owner"));
  });
  afterEach(async () => {
    const users = await prisma.user.findMany({ where: { email: { endsWith: domain } } });
    await prisma.user.deleteMany({ where: { id: { in: users.map((user) => user.id) } } });
    await prisma.tenant.deleteMany({ where: { slug: { in: users.map((u) => `user-${u.id}`) } } });
    await prisma.accessGrant.deleteMany({ where: { email: { endsWith: domain } } });
    await prisma.accessAudit.deleteMany({ where: { targetEmail: { endsWith: domain } } });
    vi.unstubAllEnvs();
  });
  afterAll(async () => {
    await prisma.authEvent.deleteMany({ where: { ipAddress: { startsWith: network } } });
    await prisma.authRateLimit.deleteMany({ where: { key: { contains: network.split(":")[2] } } });
    await prisma.$disconnect();
  });

  describe("signing in", () => {
    it("creates a passkey from a setup link, signs out and signs in again", async () => {
      const { browser, passkey, userId } = await newMember();
      expect(await browser.session()).toMatchObject({
        user: { id: userId, email: at("owner"), role: "OWNER", tenantSlug: "personal" },
        isFresh: true,
      });

      expect((await browser.library("POST", "sign-out", {})).status).toBe(200);
      expect(await browser.session()).toBeNull();
      expect(await sessionsOf(userId)).toBe(0);

      expect((await browser.signIn(passkey)).status).toBe(200);
      expect((await browser.session())?.user.id).toBe(userId);
      expect(await eventsOf(userId)).toEqual([
        "PASSKEY_ADDED",
        "SIGNED_IN",
        "SIGNED_OUT",
        "SIGNED_IN",
      ]);
    });

    it("keeps its cookies away from scripts, other sites and plain http", async () => {
      const { browser, passkey } = await newMember();
      const cookies = (await browser.signIn(passkey)).headers.getSetCookie();
      const session = cookies.find((cookie) => cookie.startsWith("__Host-wyn.session_token="));
      for (const attribute of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/", "Max-Age=86400"]) {
        expect(session).toContain(attribute);
      }
      expect(session).not.toContain("Domain");
    });

    it("refuses to use the same response twice", async () => {
      const { passkey } = await newMember();
      const browser = new Browser();
      const asked = await browser.library("GET", "passkey/generate-authenticate-options");
      const challengeCookie = browser.cookie("__Host-wyn.better-auth-passkey")!;
      const response = passkey.get(await asked.json(), { origin: APP });
      const send = () => browser.library("POST", "passkey/verify-authentication", { response });

      expect((await send()).status).toBe(200);
      browser.setCookie("__Host-wyn.better-auth-passkey", challengeCookie);
      expect((await send()).status).toBe(400);
    });

    it("refuses a response made for another website, even the passkey domain's own", async () => {
      const { passkey } = await newMember();
      for (const origin of ["https://evil.example", `https://${PASSKEY_DOMAIN}`]) {
        const browser = new Browser();
        expect((await browser.signIn(passkey, { origin })).status).toBe(400);
        expect(await browser.session()).toBeNull();
      }
    });

    it("requires a face, fingerprint or passcode, both to create a passkey and to use it", async () => {
      const link = (await createSetupLink(at("owner")))!;
      const browser = new Browser();
      await browser.openLink(link.url);
      const passkey = new SoftwarePasskey();
      expect((await browser.register(passkey, { verifyUser: false })).ok).toBe(false);
      expect(await passkeysOf(link.userId)).toHaveLength(0);

      expect((await browser.register(passkey)).status).toBe(200);
      expect((await new Browser().signIn(passkey, { verifyUser: false })).status).toBe(400);
    });

    it("refuses a passkey it doesn't know", async () => {
      const browser = new Browser();
      expect((await browser.signIn(new SoftwarePasskey())).status).toBe(401);
      expect(
        await prisma.authEvent.count({
          where: { type: "SIGN_IN_FAILED", ipAddress: browser.address },
        })
      ).toBe(1);
    });

    it("doesn't accept a session token copied from the database", async () => {
      const { userId } = await newMember();
      const { token } = await prisma.authSession.findFirstOrThrow({ where: { userId } });
      const thief = new Browser();
      for (const value of [token, `${token}.`, encodeURIComponent(`${token}.${token}`)]) {
        thief.setCookie("__Host-wyn.session_token", value);
        expect(await thief.session()).toBeNull();
      }
      expect(await sessionsOf(userId)).toBe(1);
    });
  });

  describe("sessions", () => {
    it("ends after 24 hours, however active the person is", async () => {
      const { browser, userId } = await newMember();
      const { createdAt, expiresAt } = await prisma.authSession.findFirstOrThrow({
        where: { userId },
      });
      expect(Math.round((expiresAt.getTime() - createdAt.getTime()) / HOUR_MS)).toBe(24);

      await changeSession(userId, { expiresAt: new Date(Date.now() + 60_000) });
      const { locksIn } = (await (await browser.touch()).json()) as { locksIn: number };
      expect(locksIn).toBeLessThanOrEqual(60_000);

      await changeSession(userId, { expiresAt: ago(1) });
      expect(await browser.session()).toBeNull();
      expect((await browser.touch()).status).toBe(401);
    });

    it("ends after an hour without activity, even while requests continue", async () => {
      const { browser, userId } = await newMember();
      await changeSession(userId, { lastActiveAt: ago(HOUR_MS - 60_000) });
      for (let request = 0; request < 3; request++) {
        const { locksIn } = (await browser.session())!;
        expect(locksIn).toBeLessThanOrEqual(60_000);
      }

      expect((await browser.touch()).status).toBe(200);
      expect((await browser.session())!.locksIn).toBeGreaterThan(HOUR_MS - 60_000);

      await changeSession(userId, { lastActiveAt: ago(HOUR_MS) });
      expect(await browser.session()).toBeNull();
      expect(await sessionsOf(userId)).toBe(0);
    });

    it("doesn't let a locked session add a passkey", async () => {
      const { browser, userId } = await newMember();
      await changeSession(userId, { lastActiveAt: ago(HOUR_MS) });
      expect((await browser.library("GET", "passkey/generate-register-options")).status).toBe(403);
      expect(await sessionsOf(userId)).toBe(0);
    });

    it("ends on the next request once someone loses access, and stops them returning", async () => {
      const owner = { email: at("owner"), role: "OWNER" } as const;
      await grantAccess(owner, { email: at("analyst"), role: "ANALYST" });
      const { browser, passkey, userId } = await newMember("analyst");
      const link = (await createSetupLink(at("analyst")))!;
      expect((await browser.session())?.user.role).toBe("ANALYST");

      const grant = await prisma.accessGrant.findUniqueOrThrow({
        where: { email: at("analyst") },
      });
      await updateAccess(owner, grant.id, null);
      expect(await browser.session()).toBeNull();
      expect(await sessionsOf(userId)).toBe(0);
      expect((await browser.signIn(passkey)).status).toBe(403);
      expect((await new Browser().openLink(link.url)).status).toBe(400);
      expect(await createSetupLink(at("analyst"))).toBeNull();
    });

    it("leaves one session after confirming again, and never switches person", async () => {
      const owner = await newMember();
      await grantAccess(
        { email: at("owner"), role: "OWNER" },
        { email: at("analyst"), role: "ANALYST" }
      );
      const analyst = await newMember("analyst");
      await changeSession(owner.userId, { createdAt: ago(10 * 60_000) });
      const before = (await owner.browser.session())!;
      expect(before.isFresh).toBe(false);

      expect((await owner.browser.signIn(analyst.passkey)).status).toBe(403);
      expect((await owner.browser.session())?.id).toBe(before.id);

      expect((await owner.browser.signIn(owner.passkey)).status).toBe(200);
      const after = (await owner.browser.session())!;
      expect(after.isFresh).toBe(true);
      expect(after.id).not.toBe(before.id);
      expect(await sessionsOf(owner.userId)).toBe(1);
    });

    it("signs out everywhere, and cancels a setup link that is still open", async () => {
      const { browser, passkey, userId } = await newMember();
      const phone = new Browser();
      await phone.signIn(passkey);
      const link = (await createSetupLink(at("owner")))!;

      const response = await browser.send(sessionsRoute.DELETE, "DELETE", "settings/sessions");
      expect(await response.json()).toEqual({ signedOut: 2 });
      expect(await phone.session()).toBeNull();
      expect((await new Browser().openLink(link.url)).status).toBe(400);
      expect(await eventsOf(userId)).toContain("SIGNED_OUT_EVERYWHERE");
    });
  });

  describe("setup links", () => {
    it("works once, and not after 15 minutes", async () => {
      const link = (await createSetupLink(at("owner")))!;
      const browser = new Browser();
      await browser.openLink(link.url);
      await browser.register(new SoftwarePasskey());
      expect((await new Browser().openLink(link.url)).status).toBe(400);

      const late = (await createSetupLink(at("owner")))!;
      const lateBrowser = new Browser();
      await lateBrowser.openLink(late.url);
      await prisma.enrollmentTicket.updateMany({
        where: { userId: late.userId },
        data: { expiresAt: ago(1) },
      });
      expect((await lateBrowser.register(new SoftwarePasskey())).status).toBe(403);
      expect(await passkeysOf(late.userId)).toHaveLength(1);
    });

    it("lets only one of two people in when both use it at once", async () => {
      const link = (await createSetupLink(at("owner")))!;
      const browsers = [new Browser(), new Browser()];
      await Promise.all(browsers.map((browser) => browser.openLink(link.url)));
      const answers = await Promise.all(
        browsers.map(async (browser) => {
          const passkey = new SoftwarePasskey();
          const asked = await browser.library("GET", "passkey/generate-register-options");
          return { browser, response: passkey.create(await asked.json(), { origin: APP }) };
        })
      );
      const results = await Promise.all(
        answers.map(({ browser, response }) =>
          browser.library("POST", "passkey/verify-registration", { response, createSession: true })
        )
      );
      expect(results.map((result) => result.status).sort()).toEqual([200, 403]);
      expect(await passkeysOf(link.userId)).toHaveLength(1);
      expect(await sessionsOf(link.userId)).toBe(1);
    });

    it("still works after a cancelled prompt", async () => {
      const link = (await createSetupLink(at("owner")))!;
      const browser = new Browser();
      await browser.openLink(link.url);
      await browser.library("GET", "passkey/generate-register-options");
      // Nothing came back from the device. After a reload the cookie is enough.
      const reloaded = await browser.send(setupRoute.POST, "POST", "auth/setup", {});
      expect(await reloaded.json()).toEqual({ email: at("owner") });
      expect((await browser.register(new SoftwarePasskey())).status).toBe(200);
    });

    it("signs out whoever was using that browser", async () => {
      const { browser, userId } = await newMember();
      await grantAccess(
        { email: at("owner"), role: "OWNER" },
        { email: at("analyst"), role: "ANALYST" }
      );
      const link = (await createSetupLink(at("analyst")))!;
      await browser.openLink(link.url);
      expect(await sessionsOf(userId)).toBe(0);
      await browser.register(new SoftwarePasskey());
      expect((await browser.session())?.user.email).toBe(at("analyst"));
      expect(await passkeysOf(userId)).toHaveLength(1);
    });

    it("needs a link, a code or a session to create a passkey", async () => {
      const browser = new Browser();
      expect((await browser.library("GET", "passkey/generate-register-options")).status).toBe(403);
    });
  });

  describe("recovery", () => {
    const codeFrom = async (browser: Browser) =>
      ((await (await browser.makeCode()).json()) as { code: string }).code;

    it("replaces a lost passkey, once, and ends every other session", async () => {
      const { browser, userId } = await newMember();
      const code = await codeFrom(browser);
      const stored = await prisma.recoveryCode.findUniqueOrThrow({ where: { userId } });
      expect(stored.codeHash).not.toContain(code.replaceAll("-", ""));

      const phone = new Browser();
      expect((await phone.recover(code.toLowerCase().replaceAll("-", " "))).status).toBe(200);
      // The code alone opens nothing, and isn't used up until the passkey exists.
      expect(await phone.session()).toBeNull();
      expect(await browser.session()).not.toBeNull();
      expect((await new Browser().recover(code)).status).toBe(200);

      expect((await phone.recover(code)).status).toBe(200);
      expect((await phone.register(new SoftwarePasskey())).status).toBe(200);
      expect((await phone.session())?.user.id).toBe(userId);
      expect(await browser.session()).toBeNull();
      expect((await new Browser().recover(code)).status).toBe(400);
      expect(await passkeysOf(userId)).toHaveLength(2);
      expect(await eventsOf(userId)).toContain("RECOVERY_CODE_USED");
    });

    it("stops an earlier code, and anyone halfway through using it", async () => {
      const { browser } = await newMember();
      const first = await codeFrom(browser);
      const thief = new Browser();
      await thief.recover(first);
      const second = await codeFrom(browser);
      expect(second).not.toBe(first);
      expect((await thief.register(new SoftwarePasskey())).status).toBe(403);
      expect((await new Browser().recover(first)).status).toBe(400);
    });

    it("allows five wrong codes per address, and doesn't block anyone else", async () => {
      const { browser } = await newMember();
      const code = await codeFrom(browser);
      const guesser = new Browser();
      for (let attempt = 0; attempt < 5; attempt++) {
        expect((await guesser.recover("WRONG-WRONG-WRONG-WRONG-WRONG")).status).toBe(400);
      }
      expect((await guesser.recover(code)).status).toBe(429);
      expect((await new Browser().recover(code)).status).toBe(200);
    });
  });

  describe("notifications about signing in", () => {
    const sent = vi.fn();
    beforeEach(() => {
      vi.stubEnv("PUSH_PRIVATE_KEY", Buffer.alloc(32, 7).toString("base64"));
      vi.stubGlobal("fetch", sent.mockReset().mockResolvedValue(new Response()));
    });
    afterEach(() => vi.unstubAllGlobals());

    /** Someone with notifications on, and what they've been told since the last time this was asked. */
    async function listener() {
      const member = await newMember();
      const phone = new SoftwareBrowser();
      expect((await member.browser.turnOnNotifications(phone)).status).toBe(200);
      const news = async () => {
        for (const work of afterwards.splice(0)) await work();
        const titles = sent.mock.calls.map(([, request]) => phone.read(request.body).title);
        sent.mockClear();
        return titles;
      };
      await news();
      return { ...member, news };
    }

    it("tells about a sign-in only in a browser it hasn't seen this person in", async () => {
      const { browser, passkey, news } = await listener();
      await browser.library("POST", "sign-out", {});
      expect((await browser.signIn(passkey)).status).toBe(200);
      // Confirming that it's them isn't signing in.
      expect((await browser.signIn(passkey)).status).toBe(200);
      expect(await news()).toEqual([]);

      const laptop = new Browser();
      expect((await laptop.signIn(passkey)).status).toBe(200);
      expect(await news()).toEqual(["New sign-in to your account"]);
      await laptop.library("POST", "sign-out", {});
      expect((await laptop.signIn(passkey)).status).toBe(200);
      expect(await news()).toEqual([]);
    });

    it("isn't fooled by the mark of someone else who uses that browser", async () => {
      const { passkey, news } = await listener();
      const owner = { email: at("owner"), role: "OWNER" } as const;
      await grantAccess(owner, { email: at("analyst"), role: "ANALYST" });
      const { browser: shared } = await newMember("analyst");
      await shared.library("POST", "sign-out", {});
      expect((await shared.signIn(passkey)).status).toBe(200);
      expect(await news()).toEqual(["New sign-in to your account"]);
    });

    it("tells about passkeys and a used recovery code, once each", async () => {
      const { browser, userId, news } = await listener();
      expect((await browser.register(new SoftwarePasskey())).status).toBe(200);
      expect(await news()).toEqual(["A passkey was added to your account"]);

      expect((await browser.removePasskey((await passkeysOf(userId))[0].id)).status).toBe(200);
      expect(await news()).toEqual(["A passkey was removed from your account"]);

      const { code } = (await (await browser.makeCode()).json()) as { code: string };
      const thief = new Browser();
      await thief.recover(code);
      expect((await thief.register(new SoftwarePasskey())).status).toBe(200);
      expect(await news()).toEqual(["Your recovery code was used"]);
    });

    it("says nothing to someone who turned it off, and nothing after signing out everywhere", async () => {
      const { browser, passkey, userId, news } = await listener();
      await prisma.notificationSettings.update({ where: { userId }, data: { security: false } });
      await new Browser().signIn(passkey);
      expect(await news()).toEqual([]);

      await browser.send(sessionsRoute.DELETE, "DELETE", "settings/sessions");
      expect(await prisma.pushDevice.count({ where: { userId } })).toBe(0);
    });

    it("stops once someone loses access", async () => {
      const owner = { email: at("owner"), role: "OWNER" } as const;
      await grantAccess(owner, { email: at("analyst"), role: "ANALYST" });
      const { browser, userId } = await newMember("analyst");
      await browser.turnOnNotifications(new SoftwareBrowser());
      expect(await prisma.pushDevice.count({ where: { userId } })).toBe(1);
      const { id } = await prisma.accessGrant.findUniqueOrThrow({
        where: { email: at("analyst") },
      });
      await updateAccess(owner, id, null);
      expect(await prisma.pushDevice.count({ where: { userId } })).toBe(0);
    });
  });

  describe("sensitive changes", () => {
    it("asks for the passkey again after five minutes", async () => {
      const { browser, passkey, userId } = await newMember();
      await changeSession(userId, { createdAt: ago(5 * 60_000) });
      const [{ id }] = await passkeysOf(userId);
      const refused = [
        await browser.makeCode(),
        await browser.removePasskey(id),
        await browser.library("GET", "passkey/generate-register-options"),
        await browser.library("POST", "passkey/verify-registration", { response: {} }),
      ];
      for (const response of refused) {
        expect(response.status).toBe(403);
        expect(await response.json()).toMatchObject({ code: "PASSKEY_REQUIRED" });
      }

      await browser.signIn(passkey);
      expect((await browser.makeCode()).status).toBe(200);
      expect((await browser.register(new SoftwarePasskey())).status).toBe(200);
      expect(await passkeysOf(userId)).toHaveLength(2);
    });

    it("removes a passkey, ends other sessions and never leaves someone with none", async () => {
      const { browser, passkey, userId } = await newMember();
      const [first] = await passkeysOf(userId);
      expect((await browser.removePasskey(first.id)).status).toBe(409);

      const lost = new SoftwarePasskey();
      await browser.register(lost);
      const lostPhone = new Browser();
      await lostPhone.signIn(lost);
      const second = (await passkeysOf(userId)).find(({ id }) => id !== first.id)!;

      const both = await Promise.all([
        browser.removePasskey(second.id),
        browser.removePasskey(first.id),
      ]);
      expect(both.map((response) => response.status).sort()).toEqual([200, 409]);
      expect(await passkeysOf(userId)).toHaveLength(1);
      expect(await lostPhone.session()).toBeNull();
      expect((await browser.session())?.user.id).toBe(userId);

      const left = both[0].ok ? passkey : lost;
      const gone = both[0].ok ? lost : passkey;
      expect((await new Browser().signIn(left)).status).toBe(200);
      expect((await new Browser().signIn(gone)).status).toBe(401);
    });

    it("refuses every other sensitive action after five minutes, and changes nothing", async () => {
      const { browser, passkey, userId } = await newMember();
      await grantAccess(
        { email: at("owner"), role: "OWNER" },
        { email: at("analyst"), role: "ANALYST" }
      );
      const grant = await prisma.accessGrant.findFirstOrThrow({ where: { email: at("analyst") } });
      const tenantId = (await browser.session())!.user.tenantId!;
      const bank = await prisma.plaidItem.create({
        data: { tenantId, plaidItemId: domain, accessTokenEncrypted: "unused" },
      });
      const brokerage = await prisma.snapTradeConnection.create({
        data: { tenantId, snapTradeAuthorizationId: domain },
      });

      const actions: [Handler, string, string, object?][] = [
        [linkTokenRoute.POST, "POST", "plaid/link-token"],
        [withParams(plaidItemRoute.DELETE, { itemId: bank.id }), "DELETE", "plaid/items/x"],
        [brokerageLoginRoute.POST, "POST", "snaptrade/login"],
        [
          withParams(connectionRoute.DELETE, { connectionId: brokerage.id }),
          "DELETE",
          "snaptrade/connections/x",
        ],
        [transactionsExportRoute.GET, "GET", "transactions/export"],
        [backupRoute.GET, "GET", "settings/backup"],
        [habitsExportRoute.GET, "GET", "habits/export"],
        [freshRoute.GET, "GET", "auth/fresh"],
        [teamRoute.POST, "POST", "admin/team", { email: at("new"), role: "ADMIN" }],
        [
          withParams(memberRoute.PATCH, { grantId: grant.id }),
          "PATCH",
          "admin/team/x",
          { role: "ADMIN" },
        ],
        [withParams(memberRoute.DELETE, { grantId: grant.id }), "DELETE", "admin/team/x"],
      ];
      try {
        await changeSession(userId, { createdAt: ago(5 * 60_000) });
        for (const [handler, method, path, body] of actions) {
          const response = await browser.send(handler, method, path, body);
          expect([path, response.status]).toEqual([path, 403]);
          expect(await response.json()).toMatchObject({ code: "PASSKEY_REQUIRED" });
        }
        expect(await prisma.plaidItem.count({ where: { id: bank.id } })).toBe(1);
        expect(await prisma.snapTradeConnection.count({ where: { id: brokerage.id } })).toBe(1);
        const grants = await prisma.accessGrant.findMany({
          where: { email: { endsWith: domain } },
        });
        expect(grants.map(({ email, role }) => [email, role])).toEqual([
          [at("analyst"), "ANALYST"],
        ]);
        expect(await eventsOf(userId)).not.toContain("DATA_EXPORTED");

        await browser.signIn(passkey);
        for (const [handler, method, path] of actions.slice(4, 8)) {
          expect([path, (await browser.send(handler, method, path)).status]).toEqual([path, 200]);
        }
        const exported = (await eventsOf(userId)).filter((type) => type === "DATA_EXPORTED");
        expect(exported).toHaveLength(3);
      } finally {
        await prisma.plaidItem.delete({ where: { id: bank.id } });
        await prisma.snapTradeConnection.delete({ where: { id: brokerage.id } });
      }
    });

    it("still answers not found to someone who may not manage the team", async () => {
      await grantAccess(
        { email: at("owner"), role: "OWNER" },
        { email: at("analyst"), role: "ANALYST" }
      );
      const { browser, userId } = await newMember("analyst");
      await changeSession(userId, { createdAt: ago(5 * 60_000) });
      const body = { email: at("new"), role: "ANALYST" };
      expect((await browser.send(teamRoute.POST, "POST", "admin/team", body)).status).toBe(404);
    });

    it("renames only your own passkeys", async () => {
      const owner = await newMember();
      await grantAccess(
        { email: at("owner"), role: "OWNER" },
        { email: at("analyst"), role: "ANALYST" }
      );
      const analyst = await newMember("analyst");
      const [{ id }] = await passkeysOf(owner.userId);

      expect((await analyst.browser.renamePasskey(id, "Mine now")).status).toBe(404);
      expect((await owner.browser.renamePasskey(id, "  ")).status).toBe(400);
      expect((await owner.browser.renamePasskey(id, "x".repeat(61))).status).toBe(400);
      expect((await owner.browser.renamePasskey(id, " My phone ")).status).toBe(200);
      expect((await passkeysOf(owner.userId))[0].name).toBe("My phone");
    });

    it("lists only your own devices and activity, without the ones that have locked", async () => {
      const { browser, passkey, userId } = await newMember();
      await grantAccess(
        { email: at("owner"), role: "OWNER" },
        { email: at("analyst"), role: "ANALYST" }
      );
      await newMember("analyst");
      await changeSession(userId, { lastActiveAt: ago(HOUR_MS) });
      await browser.signIn(passkey);
      const elsewhere = new Browser();
      await elsewhere.signIn(passkey);

      const overview = await getSecurityOverview((await browser.session())!);
      expect(overview.passkeys).toHaveLength(1);
      expect(overview.codeMadeOn).toBeNull();
      expect(overview.devices.map((device) => device.isThisOne).sort()).toEqual([false, true]);
      expect(overview.events).toHaveLength((await eventsOf(userId)).length);
    });

    it("can't remove someone else's passkey", async () => {
      const owner = await newMember();
      await grantAccess(
        { email: at("owner"), role: "OWNER" },
        { email: at("analyst"), role: "ANALYST" }
      );
      const analyst = await newMember("analyst");
      const [theirs] = await passkeysOf(owner.userId);
      expect((await analyst.browser.removePasskey(theirs.id)).status).toBe(404);
      expect(await passkeysOf(owner.userId)).toHaveLength(1);
    });
  });

  it("answers only the listed addresses, from its own pages, and never in the demo", async () => {
    const { browser } = await newMember();
    const unlisted = [
      ["GET", "get-session"],
      ["GET", "list-sessions"],
      ["GET", "passkey/list-user-passkeys"],
      ["POST", "passkey/delete-passkey"],
      ["POST", "passkey/update-passkey"],
      ["POST", "update-user"],
      ["POST", "sign-in/email"],
      ["POST", "sign-up/email"],
      ["GET", "sign-out"],
      ["POST", "passkey/verify-authentication/"],
      ["POST", "Passkey/Verify-Authentication"],
    ] as const;
    for (const [method, path] of unlisted) {
      expect((await browser.library(method, path, method === "POST" ? {} : undefined)).status).toBe(
        404
      );
    }

    const foreign = new Request(`${APP}/api/auth/sign-out`, {
      method: "POST",
      headers: { ...Object.fromEntries(browser.headers), origin: "https://evil.example" },
    });
    expect((await libraryRoute.POST(foreign)).status).toBe(403);
    expect(await browser.session()).not.toBeNull();

    vi.stubEnv("DEPLOYMENT_MODE", "demo");
    expect(await browser.session()).toBeNull();
    const asked = await browser.library("GET", "passkey/generate-authenticate-options");
    expect(asked.status).toBe(404);
    // Its data is made up, so downloads there need no passkey.
    expect((await browser.send(freshRoute.GET, "GET", "auth/fresh")).status).toBe(200);
  });

  it("clears old records but keeps recent ones", async () => {
    const { userId } = await newMember();
    const old = new Date(Date.now() - (AUTH_EVENT_DAYS + 1) * 24 * HOUR_MS);
    await prisma.authEvent.create({ data: { type: "SIGNED_IN", userId, createdAt: old } });
    await prisma.authSession.create({ data: { userId, token: domain, expiresAt: ago(1) } });
    await pruneAuthRecords();
    expect(await eventsOf(userId)).toEqual(["PASSKEY_ADDED", "SIGNED_IN"]);
    expect(await sessionsOf(userId)).toBe(1);
  });
});
