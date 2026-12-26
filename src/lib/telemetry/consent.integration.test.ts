// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  return url;
});

const mocks = vi.hoisted(() => ({ session: vi.fn(), after: vi.fn() }));
vi.mock("next-auth", () => ({ getServerSession: mocks.session }));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: mocks.after,
}));

// Reads request cookies, which don't exist here.
vi.mock("@/lib/visitor-zone", () => ({ visitorToday: async () => new Date() }));

import * as consentRoute from "@/app/api/telemetry/consent/route";
import * as exportRoute from "@/app/api/telemetry/export/route";
import * as telemetryRoute from "@/app/api/telemetry/route";
import { prisma } from "@/lib/prisma";
import { exportUsage, getActorId, getConsent, setConsent } from "@/lib/telemetry/consent";
import { EVENT_VERSION } from "@/lib/telemetry/contract/events";
import type { BrowserBatch } from "@/lib/telemetry/contract/schema";
import { readBatch, recordUsage, type UsageSummary } from "@/lib/telemetry/usage";

const domain = `consent-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.test`;
const session = "0d9f7c52-6f0e-4b8f-9d3c-0f7f0a4a1c55";

/** One page view, with a new id each time. */
const newBatch = (): BrowserBatch => ({
  v: EVENT_VERSION,
  device: "desktop",
  sentAt: Date.now(),
  events: [
    {
      id: crypto.randomUUID(),
      seq: 0,
      at: Date.now(),
      session,
      name: "page_view",
      path: "/app/portfolio/SHOP.TO",
      props: {},
    },
  ],
});
const store = (owner: { tenantId: string; actorId: string }, batch = newBatch()) =>
  recordUsage(owner, readBatch(owner.actorId, batch, Date.now()).records);

const request = (method: string, body?: unknown) =>
  new Request("http://localhost/api/telemetry", {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const send = async (batch = newBatch()) => (await telemetryRoute.POST(request("POST", batch)))!;
const erase = async () => (await telemetryRoute.DELETE(request("DELETE")))!;
const decide = async (enabled: boolean, source: string) =>
  (await consentRoute.PUT(request("PUT", { enabled, source })))!;

describe.skipIf(!databaseUrl)("usage consent against a real database", () => {
  let tenantId: string;
  let me: string;
  let partner: string;

  const signInAs = (id: string, name: string) =>
    mocks.session.mockResolvedValue({ user: { id, email: `${name}@${domain}`, role: "MEMBER" } });
  const eventsOf = (userId: string) => prisma.usageEvent.count({ where: { actor: { userId } } });

  beforeEach(async () => {
    // Two people sharing the owner's workspace.
    vi.stubEnv("OWNER_EMAIL", `me@${domain}`);
    vi.stubEnv("ADMIN_EMAILS", `me@${domain},partner@${domain}`);
    vi.stubEnv("POSTHOG_KEY", "phc_test");
    const tenant = await prisma.tenant.upsert({
      where: { slug: "personal" },
      update: { slug: "personal" },
      create: { slug: "personal", name: "Personal", kind: "PERSONAL" },
    });
    tenantId = tenant.id;
    [me, partner] = await Promise.all(
      ["me", "partner"].map(
        async (name) =>
          (await prisma.user.create({ data: { email: `${name}@${domain}`, name, tenantId } })).id
      )
    );
    signInAs(me, "me");
  });

  afterEach(async () => {
    await prisma.user.deleteMany({ where: { email: { endsWith: domain } } });
    await prisma.usageEvent.deleteMany({ where: { sessionId: domain } });
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  afterAll(() => prisma.$disconnect());

  it("records nothing and sends nothing for someone who hasn't answered", async () => {
    const batch = newBatch();
    expect(await getConsent(me)).toEqual({ enabled: false, invite: true });
    expect((await send(batch)).status).toBe(403);
    // Under anybody's name. Other test files add and remove events at the same time.
    const ids = (batch.events as { id: string }[]).map((event) => event.id);
    expect(await prisma.usageEvent.count({ where: { id: { in: ids } } })).toBe(0);
    expect(mocks.after).not.toHaveBeenCalled();
  });

  it("records only for the person who agreed, not for others in the workspace", async () => {
    expect((await decide(true, "invitation")).status).toBe(200);
    expect(await (await send()).json()).toEqual({ accepted: 1, rejected: 0 });
    expect(mocks.after).toHaveBeenCalledOnce();

    signInAs(partner, "partner");
    expect((await send()).status).toBe(403);
    expect(await eventsOf(me)).toBe(1);
    expect(await eventsOf(partner)).toBe(0);

    const summary = (await (await telemetryRoute.GET())!.json()) as UsageSummary;
    expect(summary).toMatchObject({ totalEvents: 0, topPages: [] });
  });

  it("stops at once when turned off, and doesn't ask again", async () => {
    await setConsent(me, true, "settings");
    await send();
    await decide(false, "settings");
    expect((await send()).status).toBe(403);
    expect(await eventsOf(me)).toBe(1);
    expect(await getConsent(me)).toEqual({ enabled: false, invite: false });
  });

  it("stops until people agree again when what they agreed to has changed", async () => {
    await setConsent(me, true, "settings");
    await setConsent(partner, false, "invitation");
    await prisma.telemetryIdentity.updateMany({
      where: { userId: { in: [me, partner] } },
      data: { policyVersion: 0 },
    });
    expect(await getConsent(me)).toEqual({ enabled: false, invite: true });
    expect((await send()).status).toBe(403);
    // A no is never asked again.
    expect(await getConsent(partner)).toEqual({ enabled: false, invite: false });
  });

  it("stores an event once, however often it is sent", async () => {
    await setConsent(me, true, "settings");
    const batch = newBatch();
    await Promise.all([send(batch), send(batch), send(batch)]);
    await send(batch);
    expect(await eventsOf(me)).toBe(1);
  });

  it("stores the good events in a batch and leaves out the rest", async () => {
    await setConsent(me, true, "settings");
    const batch = newBatch();
    batch.events.push({ ...(batch.events[0] as object), props: { amount: 1200 } });
    expect(await (await send(batch)).json()).toEqual({ accepted: 1, rejected: 1 });
    const [event] = await prisma.usageEvent.findMany({ where: { actor: { userId: me } } });
    expect(event).toMatchObject({ version: EVENT_VERSION, seq: 0, device: "desktop", props: {} });
  });

  it("leaves no trace of the old id after deleting", async () => {
    await Promise.all([setConsent(me, true, "settings"), setConsent(partner, true, "settings")]);
    await send();
    const partnerActor = (await getActorId(partner))!;
    await store({ tenantId, actorId: partnerActor });
    // From before tracking was per person.
    await prisma.usageEvent.create({ data: { tenantId, name: "page_view", sessionId: domain } });

    const oldActor = (await getActorId(me))!;
    const [oldEvent] = await prisma.usageEvent.findMany({ where: { actorId: oldActor } });
    expect(await (await erase()).json()).toEqual({ deleted: 2 });

    // Every column of every table that could hold it, as text.
    const [{ found }] = await prisma.$queryRaw<{ found: bigint }[]>`
      SELECT (SELECT count(*) FROM "UsageEvent" t WHERE t::text LIKE ${`%${oldActor}%`})
           + (SELECT count(*) FROM "TelemetryIdentity" t WHERE t::text LIKE ${`%${oldActor}%`})
           + (SELECT count(*) FROM "TelemetryConsentLog" t WHERE t::text LIKE ${`%${oldActor}%`})
           AS found`;
    expect(Number(found)).toBe(0);
    expect(await eventsOf(partner)).toBe(1);

    // Still on, under an id and a session that can't be matched to the old ones.
    expect((await send()).status).toBe(200);
    const [newEvent] = await prisma.usageEvent.findMany({ where: { actor: { userId: me } } });
    expect(newEvent.actorId).not.toBe(oldActor);
    expect(newEvent.sessionId).not.toBe(oldEvent.sessionId);
  });

  it("drops a batch that arrives under an id that was just deleted", async () => {
    await setConsent(me, true, "settings");
    const oldActor = (await getActorId(me))!;
    await erase();
    expect(await store({ tenantId, actorId: oldActor })).toBe(false);
    expect(await eventsOf(me)).toBe(0);
  });

  it("deletes every event even while more are arriving", async () => {
    await setConsent(me, true, "settings");
    const oldActor = (await getActorId(me))!;
    const arriving = Array.from({ length: 12 }, () => store({ tenantId, actorId: oldActor }));
    await Promise.all([...arriving, erase()]);
    expect(await eventsOf(me)).toBe(0);
    expect(await prisma.usageEvent.count({ where: { actorId: oldActor } })).toBe(0);
  });

  it("lets someone download what is held, including each decision", async () => {
    await setConsent(me, true, "invitation");
    await send();
    await setConsent(me, false, "settings");

    const response = (await exportRoute.GET(new Request("http://localhost/export")))!;
    expect(response.headers.get("Content-Disposition")).toMatch(
      /^attachment; filename="usage-data-/
    );
    const text = await response.text();
    expect(text).not.toContain("SHOP");
    expect(text).not.toContain(domain);

    const data = JSON.parse(text) as Awaited<ReturnType<typeof exportUsage>>;
    expect(data.you).toMatchObject({ enabled: false });
    expect(data.events).toMatchObject([{ name: "page_view", path: "/app/portfolio/[id]" }]);
    expect(data.decisions.map(({ action, source }) => [action, source])).toEqual([
      ["ENABLED", "invitation"],
      ["DISABLED", "settings"],
    ]);
  });
});
