// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import { randomUUID } from "node:crypto";

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Hoisted, so that it happens before the database client is imported.
const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  return url;
});

import { prisma } from "@/lib/prisma";
import { eraseUsage, getActorId, setConsent } from "@/lib/telemetry/consent";
import { platformEventSchema } from "@/lib/telemetry/contract/schema";
import { verifyRequest } from "@/lib/telemetry/contract/signing";
import {
  drainToPlatform,
  forwardSoon,
  PlatformUnavailable,
  sendAllAgain,
} from "@/lib/telemetry/platform";
import { recordUsage, type UsageRecord } from "@/lib/telemetry/usage";

const domain = `platform-${randomUUID().slice(0, 8)}.test`;
const KEY = "test-gateway-key";

type Request = {
  path: string;
  body: { events?: { id: string; actor: string }[]; actors?: string[] };
};

describe.skipIf(!databaseUrl)("sending events to the platform", () => {
  let tenantId: string;
  let userId: string;
  let actorId: string;
  let requests: Request[];
  let answer: () => Response;

  const record = (): UsageRecord => ({
    id: randomUUID(),
    version: 2,
    seq: 0,
    occurredAt: new Date(),
    sessionId: "0123456789abcdef0123456789abcdef",
    device: "phone",
    name: "page_view",
    path: "/app",
    props: {},
  });
  // Other tests may leave events in the same database, so only look at our own.
  const sentFor = (actor: string) =>
    requests.flatMap(({ body }) => body.events ?? []).filter((event) => event.actor === actor);
  const waiting = () => prisma.usageEvent.count({ where: { actorId, forwardedAt: null } });

  beforeEach(async () => {
    vi.stubEnv("TELEMETRY_GATEWAY_URL", "https://gateway.test");
    vi.stubEnv("TELEMETRY_GATEWAY_KEY", KEY);
    requests = [];
    answer = () => Response.json({ accepted: 1, rejected: 0 });
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const headers = init.headers as Record<string, string>;
      const { pathname } = new URL(url);
      const body = String(init.body);
      const signed = {
        method: init.method!,
        path: pathname,
        body,
        client: headers["x-telemetry-client"],
        time: headers["x-telemetry-time"],
      };
      expect(verifyRequest(KEY, signed, headers["x-telemetry-signature"])).toBe(true);
      requests.push({ path: pathname, body: JSON.parse(body) });
      return answer();
    });

    const tenant = await prisma.tenant.create({
      data: { slug: `platform-${randomUUID()}`, name: "Platform", kind: "PERSONAL" },
    });
    tenantId = tenant.id;
    const user = await prisma.user.create({ data: { email: `me@${domain}`, tenantId } });
    userId = user.id;
    await setConsent(userId, true, "settings");
    actorId = (await getActorId(userId))!;
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await prisma.telemetryErasure.deleteMany({ where: { actorId } });
    await prisma.user.deleteMany({ where: { email: { endsWith: domain } } });
    await prisma.tenant.deleteMany({ where: { id: tenantId } });
  });

  afterAll(() => prisma.$disconnect());

  it("sends each event once, in the shape the platform expects", async () => {
    await recordUsage({ tenantId, actorId }, [record(), record()]);
    await drainToPlatform();
    expect(sentFor(actorId)).toHaveLength(2);
    expect(platformEventSchema.safeParse(sentFor(actorId)[0]).success).toBe(true);
    expect(await waiting()).toBe(0);

    await drainToPlatform();
    expect(sentFor(actorId)).toHaveLength(2);
  });

  it("keeps events while the platform is away, and leaves it alone for a minute", async () => {
    await recordUsage({ tenantId, actorId }, [record()]);
    answer = () => new Response("down", { status: 503 });
    await expect(drainToPlatform()).rejects.toThrow(PlatformUnavailable);

    const now = Date.now();
    await forwardSoon(now);
    const tried = requests.length;
    await forwardSoon(now + 1_000);
    expect(requests.length).toBe(tried);
    expect(await waiting()).toBe(1);

    answer = () => Response.json({ accepted: 1, rejected: 0 });
    await forwardSoon(now + 61_000);
    expect(await waiting()).toBe(0);
  });

  it("can send everything again, for a platform that lost its data", async () => {
    await recordUsage({ tenantId, actorId }, [record(), record()]);
    await drainToPlatform();
    await sendAllAgain();
    await drainToPlatform();
    const ids = sentFor(actorId).map((event) => event.id);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(2);
    expect(await waiting()).toBe(0);
  });

  it("doesn't send events of someone who has turned tracking off", async () => {
    await recordUsage({ tenantId, actorId }, [record()]);
    await setConsent(userId, false, "settings");
    await drainToPlatform();
    expect(sentFor(actorId)).toEqual([]);
    expect(await waiting()).toBe(1);
  });

  it("has the platform delete its copies too, then forgets the id", async () => {
    await recordUsage({ tenantId, actorId }, [record()]);
    await drainToPlatform();
    await eraseUsage(userId, tenantId);

    answer = () => new Response("down", { status: 503 });
    await expect(drainToPlatform()).rejects.toThrow(PlatformUnavailable);
    expect(await prisma.telemetryErasure.count({ where: { actorId } })).toBe(1);

    answer = () => Response.json({ erased: 1, rejected: 0 });
    await drainToPlatform();
    const erase = requests.filter((request) => request.path === "/v1/erase").at(-1);
    expect(erase?.body.actors).toContain(actorId);
    expect(await prisma.telemetryErasure.count({ where: { actorId } })).toBe(0);
  });
});
