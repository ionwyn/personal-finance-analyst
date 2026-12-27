import { afterEach, describe, expect, it, vi } from "vitest";

import { safeNextPath } from "@/lib/auth/next-path";
import { generateRecoveryCode, normalizeRecoveryCode } from "@/lib/auth/recovery";
import { authSettingsProblem } from "@/lib/auth/settings";

afterEach(() => vi.unstubAllEnvs());

describe("safeNextPath", () => {
  it("returns to the app's own pages, without anything after the path but a settings section", () => {
    expect(safeNextPath("/app/plan")).toBe("/app/plan");
    expect(safeNextPath("/setup/finish")).toBe("/setup/finish");
    expect(safeNextPath("/app/transactions?q=rent#x")).toBe("/app/transactions");
    expect(safeNextPath("/app/settings?s=security")).toBe("/app/settings?s=security");
    expect(safeNextPath("/app/settings?s=security&q=rent")).toBe("/app/settings");
  });

  it.each([
    "https://evil.example/app",
    "//evil.example/app",
    "/\\evil.example/app",
    "/app/..//evil.example",
    "javascript:alert(1)",
    "/apple",
    "/api/auth/sign-out",
    "/signin",
    "",
    undefined,
    ["/app/plan"],
  ])("sends %j to the dashboard", (next) => expect(safeNextPath(next)).toBe("/app"));
});

describe("recovery codes", () => {
  it("are 25 random characters in groups of five", () => {
    const codes = Array.from({ length: 200 }, generateRecoveryCode);
    for (const code of codes)
      expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{5}-){4}[0-9A-HJKMNP-TV-Z]{5}$/);
    expect(new Set(codes).size).toBe(200);
  });

  it("can be typed back loosely", () => {
    const code = "01AB1-CDEFG-HJKMN-PQRST-VWXYZ";
    expect(normalizeRecoveryCode(" olabi cdefg hjkmn pqrst vwxyz ")).toBe(
      normalizeRecoveryCode(code)
    );
  });
});

describe("authSettingsProblem", () => {
  const complete = {
    APP_URL: "https://finance.example.test",
    PASSKEY_DOMAIN: "finance.example.test",
    AUTH_SECRET: "x".repeat(44),
  };
  const problemWith = (changes: Partial<typeof complete>) => {
    for (const [name, value] of Object.entries({ ...complete, ...changes }))
      vi.stubEnv(name, value);
    return authSettingsProblem();
  };

  it("is satisfied by a complete setup, and by plain http only on this computer", () => {
    expect(problemWith({})).toBeNull();
    expect(problemWith({ APP_URL: "http://localhost:3000" })).toBeNull();
  });

  it.each([
    [{ APP_URL: "" }, "APP_URL"],
    [{ PASSKEY_DOMAIN: "" }, "PASSKEY_DOMAIN"],
    [{ AUTH_SECRET: "" }, "AUTH_SECRET"],
    [{ AUTH_SECRET: "short" }, "too short"],
    [{ APP_URL: "http://finance.example.test" }, "https"],
  ])("refuses %j", (changes, reason) => expect(problemWith(changes)).toContain(reason));
});
