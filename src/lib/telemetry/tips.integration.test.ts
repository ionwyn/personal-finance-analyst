// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import { randomUUID } from "node:crypto";

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  return url;
});

const mocks = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock("next-auth", () => ({ getServerSession: mocks.session }));

import { DELETE } from "@/app/api/telemetry/tips/route";
import { changeExperiment } from "@/lib/experiments/experiments";
import { prisma } from "@/lib/prisma";
import { eraseUsage, exportUsage, getActorId, setConsent } from "@/lib/telemetry/consent";
import { DAY_MS } from "@/lib/telemetry/contract/events";
import type { QueryResults } from "@/lib/telemetry/contract/queries";
import { TOOL_INPUTS, TOOLS } from "@/lib/telemetry/contract/tools";
import { PlatformUnavailable } from "@/lib/telemetry/platform";
import { getTip, getToolMethod, hideTips, refreshToolModel } from "@/lib/telemetry/tips";

const domain = `tips-${randomUUID().slice(0, 8)}.test`;
const ID = "tool-tip";

describe.skipIf(!databaseUrl)("tips", () => {
  let tenantId: string;
  let userId: string;

  const visit = async (daysAgo: number, ...paths: string[]) => {
    const actorId = await getActorId(userId);
    const sessionId = randomUUID();
    await prisma.usageEvent.createMany({
      data: paths.map((path, seq) => ({
        tenantId,
        actorId,
        sessionId,
        seq,
        path,
        name: "page_view",
        version: 2,
        occurredAt: new Date(Date.now() - daysAgo * DAY_MS),
      })),
    });
  };
  const learned = (changes: Partial<QueryResults["nextTool"]>): QueryResults["nextTool"] => ({
    learnedFrom: 900,
    weights: {},
    test: null,
    tools: [
      { id: "budgets", people: 90, first: 10, usually: 0.05 },
      { id: "markets", people: 90, first: 80, usually: 0.2 },
    ],
    ...changes,
  });
  const platformSays = (answer: QueryResults["nextTool"]) =>
    vi.stubGlobal("fetch", async () => Response.json(answer));

  beforeEach(async () => {
    vi.unstubAllGlobals();
    vi.stubEnv("TELEMETRY_GATEWAY_URL", "https://gateway.test");
    vi.stubEnv("TELEMETRY_GATEWAY_KEY", "test-gateway-key");
    await prisma.toolModel.deleteMany();
    await prisma.experiment.deleteMany({ where: { id: ID } });
    await changeExperiment(ID, { action: "start", share: 100 }, "test");

    const slug = randomUUID();
    const tenant = await prisma.tenant.create({
      data: { slug: `${slug}.${domain}`, name: "Tips", kind: "PERSONAL" },
    });
    tenantId = tenant.id;
    userId = (await prisma.user.create({ data: { email: `${slug}@${domain}`, tenantId } })).id;
    await setConsent(userId, true, "settings");
    await visit(20, "/app", TOOLS.budgets.path);
    await visit(10, "/app", "/app/portfolio");
    await visit(1, "/app");
  });

  afterAll(async () => {
    await prisma.experiment.deleteMany({ where: { id: ID } });
    await prisma.toolModel.deleteMany();
    await prisma.user.deleteMany({ where: { email: { endsWith: domain } } });
    await prisma.tenant.deleteMany({ where: { slug: { endsWith: domain } } });
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await prisma.$disconnect();
  });

  it("suggests something they haven't opened", async () => {
    expect(await getTip(userId)).toBe("plan");
    await visit(0, TOOLS.plan.path);
    expect(await getTip(userId)).toBe("recap");
  });

  it("gives no tip without permission to look at what they use", async () => {
    await setConsent(userId, false, "settings");
    expect(await getTip(userId)).toBeNull();
    // Not even once tips are for everyone.
    await changeExperiment(ID, { action: "ship" }, "test");
    expect(await getTip(userId)).toBeNull();
    await setConsent(userId, true, "settings");
    expect(await getTip(userId)).toBe("plan");
  });

  it("waits until they have had time to look around", async () => {
    await eraseUsage(userId, tenantId);
    expect(await getTip(userId)).toBeNull();
    for (const day of [3, 2, 1, 0]) await visit(day, "/app");
    expect(await getTip(userId)).toBeNull();
    await visit(8, "/app");
    expect(await getTip(userId)).toBe("budgets");
  });

  it("shows none while the experiment is off", async () => {
    await changeExperiment(ID, { action: "stop" }, "test");
    expect(await getTip(userId)).toBeNull();
  });

  it("stops when they say so, until they start over", async () => {
    mocks.session.mockResolvedValue({ user: { id: userId, email: "someone@example.test" } });
    const request = new Request("http://localhost:3000/api/telemetry/tips", { method: "DELETE" });
    expect((await DELETE(request))!.status).toBe(200);
    expect(await getTip(userId)).toBeNull();
    expect(await exportUsage(userId, tenantId)).toMatchObject({
      you: { tipsOffAt: expect.any(Date) },
    });

    // Agreeing again after the wording changed isn't starting over.
    await setConsent(userId, true, "invitation");
    expect(await getTip(userId)).toBeNull();
    await setConsent(userId, false, "settings");
    await setConsent(userId, true, "settings");
    expect(await getTip(userId)).toBe("plan");
  });

  it("only stops them for the person who asked", async () => {
    mocks.session.mockResolvedValue(null);
    const request = new Request("http://localhost:3000/api/telemetry/tips", { method: "DELETE" });
    expect((await DELETE(request))!.status).toBe(401);
    await hideTips("somebody-else");
    expect(await getTip(userId)).toBe("plan");
  });

  it("goes by what most people start to use, until the model proves better", async () => {
    platformSays(learned({}));
    expect(await refreshToolModel()).toBe("POPULARITY");
    expect(await getTip(userId)).toBe("markets");

    // Portfolio was opened ten days ago, which makes this person one for Planning.
    const weights = {
      markets: TOOL_INPUTS.map(() => 0).concat(1),
      plan: TOOL_INPUTS.map((path) => (path === "/app/portfolio" ? 2 : 0)).concat(0),
    };
    const test = { people: 500, model: 90, popular: 60, onlyModel: 40, onlyPopular: 10 };
    platformSays(learned({ weights, test }));
    expect(await refreshToolModel()).toBe("MODEL");
    expect((await getToolMethod())?.method).toBe("MODEL");
    expect(await getTip(userId)).toBe("plan");

    platformSays(learned({ weights, test: { ...test, onlyPopular: 38 } }));
    expect(await refreshToolModel()).toBe("POPULARITY");
    expect(await getTip(userId)).toBe("markets");

    platformSays(learned({ learnedFrom: 12, tools: [] }));
    expect(await refreshToolModel()).toBeNull();
    expect(await getToolMethod()).toBeNull();
    expect(await getTip(userId)).toBe("plan");
  });

  it("keeps what it learned while the platform is off, and ignores what it can't read", async () => {
    platformSays(learned({}));
    await refreshToolModel();
    vi.stubGlobal("fetch", async () => Promise.reject(new Error("offline")));
    await expect(refreshToolModel()).rejects.toThrow(PlatformUnavailable);
    expect(await getTip(userId)).toBe("markets");

    // As if the app had fewer tools when this was saved.
    await prisma.toolModel.updateMany({ data: { weights: { markets: [1, 2, 3] } } });
    expect(await getTip(userId)).toBe("plan");
  });
});
