import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  dropQueue,
  flush,
  flushOnLeave,
  isTrackingEnabled,
  setTrackingEnabled,
  track,
} from "@/lib/telemetry/client";
import { MAX_BATCH, SESSION_IDLE_MS } from "@/lib/telemetry/contract/events";
import type { BrowserBatch, BrowserEvent } from "@/lib/telemetry/contract/schema";

const fetchMock = vi.fn();
const beacon = vi.fn();

type Batch = Omit<BrowserBatch, "events"> & { events: BrowserEvent[] };
const sent = (call: number): Batch => JSON.parse(String(fetchMock.mock.calls[call][1].body));
const answer = (status: number) => new Response(status === 204 ? null : "{}", { status });
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockResolvedValue(answer(200));
  beacon.mockReturnValue(true);
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("navigator", { sendBeacon: beacon });
  vi.stubGlobal("window", {
    location: { pathname: "/app/portfolio/SHOP.TO" },
    innerWidth: 1200,
    matchMedia: () => ({ matches: false }),
  });
});

afterEach(async () => {
  setTrackingEnabled(false);
  await settle();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("permission", () => {
  it("is off until it is turned on", () => {
    track("page_view", {});
    flush();
    flushOnLeave();
    expect(isTrackingEnabled()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(beacon).not.toHaveBeenCalled();
  });

  it("throws away what is waiting when it is turned off", () => {
    setTrackingEnabled(true);
    track("page_view", {});
    setTrackingEnabled(false);
    flush();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("stops when the server says it was turned off somewhere else", async () => {
    fetchMock.mockResolvedValue(answer(403));
    setTrackingEnabled(true);
    track("page_view", {});
    flush();
    await settle();
    expect(isTrackingEnabled()).toBe(false);
  });
});

describe("what is sent", () => {
  beforeEach(() => setTrackingEnabled(true));

  it("puts events in order and hides which holding it was", () => {
    track("page_view", {});
    track("palette_opened", {});
    flush();
    const { device, events } = sent(0);
    expect(device).toBe("desktop");
    expect(events.map((event) => event.seq)).toEqual([0, 1]);
    expect(events[0].path).toBe("/app/portfolio/[id]");
    expect(events[0].session).toBe(events[1].session);
    expect(events[0].id).not.toBe(events[1].id);
  });

  it("starts a new session after half an hour of quiet", () => {
    track("page_view", {});
    vi.setSystemTime(Date.now() + SESSION_IDLE_MS + 1);
    track("page_view", {});
    flush();
    const [before, after] = sent(0).events;
    expect(after.session).not.toBe(before.session);
    expect(after.seq).toBe(0);
  });

  it("starts a new session after a deletion", async () => {
    track("page_view", {});
    flush();
    dropQueue();
    await settle();
    track("page_view", {});
    flush();
    expect(sent(1).events[0].session).not.toBe(sent(0).events[0].session);
  });

  it("sends everything when the tab closes, however much there is", async () => {
    let finish: (response: Response) => void = () => undefined;
    fetchMock.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    for (let i = 0; i < MAX_BATCH * 3; i += 1) track("page_view", {});
    flushOnLeave();
    const bodies = await Promise.all(
      beacon.mock.calls.map(async ([, blob]) => JSON.parse(await (blob as Blob).text()) as Batch)
    );
    // One batch was already on its way.
    expect(bodies.flatMap((body) => body.events)).toHaveLength(MAX_BATCH * 2);
    finish(answer(200));
  });
});

describe("when sending fails", () => {
  beforeEach(() => setTrackingEnabled(true));

  it("tries again later with the same ids, so nothing is lost or counted twice", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(answer(503));
    track("page_view", {});
    flush();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(sent(1).events).toEqual(sent(0).events);
    expect(sent(2).events).toEqual(sent(0).events);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("doesn't insist when the server refuses a batch", async () => {
    fetchMock.mockResolvedValue(answer(400));
    track("page_view", {});
    flush();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("doesn't bring back events that were deleted meanwhile", async () => {
    let fail: (error: Error) => void = () => undefined;
    fetchMock.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    track("page_view", {});
    flush();
    dropQueue();
    fail(new Error("offline"));
    await vi.advanceTimersByTimeAsync(600_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps the rest when the browser won't take it all at once", async () => {
    beacon.mockReturnValue(false);
    track("page_view", {});
    flushOnLeave();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sent(0).events).toHaveLength(1);
  });
});
