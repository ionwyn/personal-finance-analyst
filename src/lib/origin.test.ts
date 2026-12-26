import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getBaseUrl } from "@/lib/env";
import { validateRequestOrigin } from "@/lib/origin";

const statusFor = (origin: string) =>
  validateRequestOrigin(
    new Request("https://internal.test/api", { headers: { host: "internal.test", origin } })
  )?.status ?? "allowed";

describe("the app's address", () => {
  beforeEach(() => {
    vi.stubEnv("APP_URL", "");
    vi.stubEnv("NEXTAUTH_URL", "https://old.test/");
    vi.stubEnv("VERCEL_URL", "");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("falls back to NEXTAUTH_URL", () => {
    expect(getBaseUrl()).toBe("https://old.test");
    expect(statusFor("https://old.test")).toBe("allowed");
    expect(statusFor("https://elsewhere.test")).toBe(403);
  });

  it("uses APP_URL instead when it's set", () => {
    vi.stubEnv("APP_URL", "https://new.test/");
    expect(getBaseUrl()).toBe("https://new.test");
    expect(statusFor("https://new.test")).toBe("allowed");
    expect(statusFor("https://old.test")).toBe(403);
  });
});
