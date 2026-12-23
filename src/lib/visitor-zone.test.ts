import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const request = vi.hoisted(() => ({
  cookie: undefined as string | undefined,
  header: null as string | null,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (request.cookie ? { value: request.cookie } : undefined) }),
  headers: async () => ({ get: () => request.header }),
}));

import { appToday } from "@/lib/app-day";
import { toISODate } from "@/lib/calendar/dates";
import { inVisitorZone, visitorToday } from "@/lib/visitor-zone";

const today = async () => toISODate(await visitorToday());

describe("today, where the visitor is", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // The evening of December 22 in Vancouver; already the 23rd in UTC and in Tokyo.
    vi.setSystemTime(new Date("2026-12-23T02:00:00Z"));
    vi.stubEnv("APP_TIMEZONE", "UTC");
    request.cookie = undefined;
    request.header = null;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("uses the browser's timezone over the network guess and the server's setting", async () => {
    request.cookie = "America/Vancouver";
    request.header = "Asia/Tokyo";
    expect(await today()).toBe("2026-12-22");
  });

  it("uses the network guess on a first visit, and the setting when there's neither", async () => {
    request.header = "America/Vancouver";
    expect(await today()).toBe("2026-12-22");
    request.header = null;
    expect(await today()).toBe("2026-12-23");
  });

  it("ignores a cookie that isn't a timezone", async () => {
    request.cookie = "not/a-zone";
    request.header = "America/Vancouver";
    expect(await today()).toBe("2026-12-22");
  });

  it("keeps simultaneous visitors apart, all the way through slow work", async () => {
    const slowToday = async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return toISODate(appToday());
    };
    request.cookie = "America/Vancouver";
    const vancouver = inVisitorZone(slowToday);
    await Promise.resolve();
    await Promise.resolve();
    request.cookie = "Asia/Tokyo";
    const tokyo = inVisitorZone(slowToday);
    expect(await Promise.all([vancouver, tokyo])).toEqual(["2026-12-22", "2026-12-23"]);
    expect(toISODate(appToday())).toBe("2026-12-23");
  });
});
