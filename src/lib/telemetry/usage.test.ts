import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { forwardToPostHog, usageBatchSchema } from "@/lib/telemetry/usage";

const sessionId = "0d9f7c52-6f0e-4b8f-9d3c-0f7f0a4a1c55";
const batch = (events: unknown[]) => usageBatchSchema.safeParse({ sessionId, events });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("usage events", () => {
  it("accepts allowlisted events", () => {
    expect(
      batch([
        { name: "page_view", path: "/app", props: {} },
        { name: "web_vital", path: "/app", props: { metric: "LCP", value: 812 } },
        { name: "insight_dismissed", path: "/app", props: { kind: "low_balance" } },
      ]).success
    ).toBe(true);
  });

  it("rejects unknown events, extra properties and free text", () => {
    expect(batch([{ name: "merchant_viewed", path: "/app", props: {} }]).success).toBe(false);
    expect(batch([{ name: "page_view", path: "/app", props: { amount: 12 } }]).success).toBe(false);
    expect(
      batch([{ name: "insight_opened", path: "/app", props: { kind: "Paid $40 to Dr. Lee" } }])
        .success
    ).toBe(false);
  });
});

describe("PostHog forwarding", () => {
  it("does nothing without a key", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("POSTHOG_KEY", "");
    await forwardToPostHog("tenant-1", { sessionId, events: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends route shapes and the random id, nothing else about the person", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("POSTHOG_KEY", "phc_test");
    await forwardToPostHog("actor-1", {
      sessionId,
      events: [{ name: "page_view", path: "/app/portfolio/SHOP.TO?x=1", props: {} }],
    });
    const body = String(fetchMock.mock.calls[0][1].body);
    expect(body).toContain("/app/portfolio/[id]");
    expect(JSON.parse(body).batch[0].properties).toEqual({
      distinct_id: "actor-1",
      $session_id: sessionId,
      $pathname: "/app/portfolio/[id]",
      $process_person_profile: false,
      $geoip_disable: true,
    });
    expect(body).not.toContain("SHOP");
  });

  it("swallows network failures", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    vi.stubEnv("POSTHOG_KEY", "phc_test");
    await expect(
      forwardToPostHog("t", { sessionId, events: [{ name: "page_view", path: "/", props: {} }] })
    ).resolves.toBeUndefined();
  });
});
