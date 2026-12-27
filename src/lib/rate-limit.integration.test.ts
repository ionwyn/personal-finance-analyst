// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.APP_URL = "https://finance.example.test";
});

const getSession = vi.hoisted(() => vi.fn());
vi.mock("@/lib/session", () => ({ getSession }));
vi.mock("@/lib/tenant", () => ({
  resolveSessionTenant: async () => ({ tenantId: "t", tenantSlug: "t", isDemo: false }),
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => undefined }),
}));
const createAssistantTurn = vi.hoisted(() => vi.fn());
vi.mock("@/lib/assistant/pipeline", () => ({ createAssistantTurn }));

import { POST } from "@/app/api/assistant/chat/route";
import { OpenAIUnavailableError } from "@/lib/assistant/openai";
import { prisma } from "@/lib/prisma";
import { countShared, pruneRateLimits, rateLimitRequest, uncount } from "@/lib/rate-limit";

const run = `test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const keysBefore = async () => new Set((await prisma.rateLimit.findMany()).map((row) => row.key));

describe.skipIf(!process.env.TEST_DATABASE_URL)("limits shared by every server", () => {
  let before: Set<string>;
  beforeEach(async () => {
    before = await keysBefore();
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await prisma.rateLimit.deleteMany({ where: { key: { notIn: [...before] } } });
  });
  afterAll(() => prisma.$disconnect());

  it("counts every one of many requests that arrive at once", async () => {
    const counts = await Promise.all(
      Array.from({ length: 25 }, () => countShared(`${run}:burst`, 60_000))
    );
    expect(counts.map(({ count }) => count).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 25 }, (_, index) => index + 1)
    );
  });

  it("starts again once the time is up, and not before", async () => {
    const start = new Date();
    const at = (ms: number) => countShared(`${run}:window`, 60_000, new Date(start.getTime() + ms));
    expect(await at(0)).toEqual({ count: 1, resetAt: start.getTime() + 60_000 });
    expect(await at(59_000)).toEqual({ count: 2, resetAt: start.getTime() + 60_000 });
    expect(await at(60_000)).toEqual({ count: 1, resetAt: start.getTime() + 120_000 });
  });

  it("refuses what another server already used up, without storing the address", async () => {
    const options = { keyPrefix: run, limit: 2, windowMs: 60_000 };
    const request = () =>
      new Request("https://finance.example.test", { headers: { "x-forwarded-for": "192.0.2.7" } });
    // The other server's two requests: this one's memory knows nothing about them.
    await countShared(`${run}:192.0.2.7`, 60_000);
    await countShared(`${run}:192.0.2.7`, 60_000);

    const refused = await rateLimitRequest(request(), options);
    expect(refused?.status).toBe(429);
    expect(Number(refused?.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(JSON.stringify(await prisma.rateLimit.findMany())).not.toContain("192.0.2.7");
  });

  it("keeps limiting by itself when the database doesn't answer", async () => {
    vi.spyOn(prisma, "$queryRaw").mockRejectedValue(new Error("offline"));
    const options = { keyPrefix: `${run}:offline`, limit: 1, windowMs: 60_000 };
    const request = new Request("https://finance.example.test");
    expect(await rateLimitRequest(request, options)).toBeNull();
    expect((await rateLimitRequest(request, options))?.status).toBe(429);
  });

  it("forgets counts that are over", async () => {
    await countShared(`${run}:old`, 60_000, new Date(Date.now() - 120_000));
    await countShared(`${run}:new`, 60_000);
    await pruneRateLimits();
    expect((await countShared(`${run}:new`, 60_000)).count).toBe(2);
    expect((await countShared(`${run}:old`, 60_000)).count).toBe(1);
  });

  it("never takes back more than was counted", async () => {
    await countShared(`${run}:back`, 60_000);
    await uncount(`${run}:back`);
    await uncount(`${run}:back`);
    expect((await countShared(`${run}:back`, 60_000)).count).toBe(1);
  });

  describe("questions answered by OpenAI", () => {
    const answer = (...parts: string[]) => ({
      stream: new ReadableStream({
        start(controller) {
          for (const part of parts) controller.enqueue(new TextEncoder().encode(part));
          if (parts.length > 0) controller.close();
          else controller.error(new Error("cut off"));
        },
      }),
      evidence: null,
      review: () => ({}),
    });
    async function ask(person: string, model = "openai") {
      getSession.mockResolvedValue({ user: { id: `${run}-${person}` } });
      const response = await POST(
        new Request("https://finance.example.test/api/assistant/chat", {
          method: "POST",
          headers: { "x-forwarded-for": `${run}-${Math.random()}` },
          body: JSON.stringify({ messages: [{ role: "user", content: "Hi" }], model }),
        })
      );
      return { status: response.status, text: await response.text().catch(() => "cut off") };
    }

    beforeEach(() => {
      vi.stubEnv("ASSISTANT_DAILY_LIMIT", "2");
      createAssistantTurn.mockReset().mockImplementation(async () => answer("Hello"));
    });

    it("stops one person at their daily limit, and nobody else", async () => {
      expect((await ask("ann")).status).toBe(200);
      expect((await ask("ann")).status).toBe(200);
      const third = await ask("ann");
      expect(third.status).toBe(429);
      expect(third.text).toContain("today's limit of 2 questions");
      expect(third.text).toContain("in about 24 hours");
      expect(createAssistantTurn).toHaveBeenCalledTimes(2);
      expect((await ask("ben")).status).toBe(200);
    });

    it("never limits the model on this machine", async () => {
      for (let i = 0; i < 4; i += 1) expect((await ask("cat", "local")).status).toBe(200);
      expect((await ask("cat")).status).toBe(200);
    });

    it("doesn't count a question that got no answer", async () => {
      createAssistantTurn.mockRejectedValueOnce(new OpenAIUnavailableError("down"));
      expect((await ask("dee")).status).toBe(503);
      createAssistantTurn.mockResolvedValueOnce(answer());
      expect((await ask("dee")).text).toBe("cut off");
      expect((await ask("dee")).status).toBe(200);
      expect((await ask("dee")).status).toBe(200);
      expect((await ask("dee")).status).toBe(429);
    });

    it("can be turned off with 0", async () => {
      vi.stubEnv("ASSISTANT_DAILY_LIMIT", "0");
      expect((await ask("eve")).text).toContain("turned off");
    });
  });
});
