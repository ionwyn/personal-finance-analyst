import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { flush, isTrackingEnabled, setTrackingEnabled, track } from "@/lib/telemetry/client";

const fetchMock = vi.fn();
const beacon = vi.fn();

beforeEach(() => {
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
  beacon.mockReturnValue(true);
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("navigator", { sendBeacon: beacon });
  vi.stubGlobal("window", { location: { pathname: "/app" } });
});

afterEach(() => {
  setTrackingEnabled(false);
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("tracking in the browser", () => {
  it("is off until it is turned on", () => {
    track("page_view", {});
    flush();
    flush(true);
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
    fetchMock.mockResolvedValue(new Response(null, { status: 403 }));
    setTrackingEnabled(true);
    track("page_view", {});
    flush();
    await vi.waitFor(() => expect(isTrackingEnabled()).toBe(false));
  });
});
