import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { EVENT_VERSION } from "@/lib/telemetry/contract/events";
import { browserBatchSchema, type BrowserEvent } from "@/lib/telemetry/contract/schema";
import { forwardToPostHog, readBatch } from "@/lib/telemetry/usage";

const session = "0d9f7c52-6f0e-4b8f-9d3c-0f7f0a4a1c55";
const NOW = Date.UTC(2026, 11, 25, 12);

const event = (change: Record<string, unknown> = {}) => ({
  id: crypto.randomUUID(),
  seq: 0,
  at: NOW,
  session,
  name: "page_view",
  path: "/app",
  props: {},
  ...change,
});
const read = (events: unknown[], sentAt = NOW, actorId = "actor-1") =>
  readBatch(actorId, { v: EVENT_VERSION, device: "phone", sentAt, events }, NOW);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("checking what a browser sends", () => {
  it("accepts events in the contract", () => {
    const { records, rejected } = read([
      event(),
      event({ name: "page_left", props: { seconds: 41, scroll: 75 } }),
      event({ name: "web_vital", props: { metric: "LCP", value: 812 } }),
      event({ name: "feature_used", props: { feature: "budget.add" } }),
      event({ name: "form_step", props: { form: "goal", step: "abandoned" } }),
      event({ name: "insight_dismissed", props: { kind: "low_balance" } }),
    ]);
    expect(rejected).toBe(0);
    expect(records).toHaveLength(6);
    expect(records[0]).toMatchObject({ version: EVENT_VERSION, device: "phone" });
  });

  it("leaves out anything else, without losing the good ones", () => {
    const { records, rejected } = read([
      event({ name: "merchant_viewed" }),
      event({ props: { amount: 12 } }),
      event({ name: "insight_opened", props: { kind: "Paid $40 to Dr. Lee" } }),
      event({ name: "feature_used", props: { feature: "Buy SHOP.TO" } }),
      event({ name: "page_left", props: { seconds: 3, scroll: 33 } }),
      event({ note: "extra" }),
      "nonsense",
      event({ path: "/app/portfolio/SHOP.TO?q=secret" }),
    ]);
    expect(rejected).toBe(7);
    expect(records.map((record) => record.path)).toEqual(["/app/portfolio/[id]"]);
  });

  it("refuses a batch from an older or unknown version", () => {
    const batch = { v: 1, device: "phone", sentAt: NOW, events: [event()] };
    expect(browserBatchSchema.safeParse(batch).success).toBe(false);
  });

  it("works out when things happened, even if the browser's clock is wrong", () => {
    const threeHoursFast = NOW + 3 * 3_600_000;
    const { records } = read(
      [
        event({ at: threeHoursFast - 20_000 }),
        event({ at: threeHoursFast + 5_000 }),
        event({ at: 1 }),
      ],
      threeHoursFast
    );
    expect(records[0].occurredAt.getTime()).toBe(NOW - 20_000);
    // Never in the future, and never more than a day ago.
    expect(records[1].occurredAt.getTime()).toBe(NOW);
    expect(records[2].occurredAt.getTime()).toBe(NOW - 24 * 3_600_000);
  });

  it("gives the same visit a different id once the person's id has changed", () => {
    const before = read([event()], NOW, "actor-1").records[0].sessionId;
    const after = read([event()], NOW, "actor-2").records[0].sessionId;
    expect(before).not.toBe(after);
    expect(before).not.toContain(session.slice(0, 8));
  });
});

describe("PostHog forwarding", () => {
  const records = (change: Partial<BrowserEvent> = {}) => read([event(change)]).records;

  it("does nothing without a key", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("POSTHOG_KEY", "");
    await forwardToPostHog("actor-1", records());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends route shapes and random ids, nothing else about the person", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("POSTHOG_KEY", "phc_test");
    const [record] = records({ path: "/app/portfolio/SHOP.TO?x=1" });
    await forwardToPostHog("actor-1", [record]);
    const body = String(fetchMock.mock.calls[0][1].body);
    expect(JSON.parse(body).batch).toEqual([
      {
        uuid: record.id,
        event: "$pageview",
        timestamp: new Date(NOW).toISOString(),
        properties: {
          distinct_id: "actor-1",
          $session_id: record.sessionId,
          $pathname: "/app/portfolio/[id]",
          $device_type: "phone",
          $process_person_profile: false,
          $geoip_disable: true,
        },
      },
    ]);
    expect(body).not.toContain("SHOP");
  });

  it("swallows network failures", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    vi.stubEnv("POSTHOG_KEY", "phc_test");
    await expect(forwardToPostHog("t", records())).resolves.toBeUndefined();
  });
});
