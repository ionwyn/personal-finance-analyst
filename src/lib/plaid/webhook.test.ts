import { createHash } from "node:crypto";

import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const keyGet = vi.hoisted(() => vi.fn());
vi.mock("@/lib/plaid/client", () => ({
  getPlaidClient: () => ({ webhookVerificationKeyGet: keyGet }),
}));

import { verifyPlaidWebhook } from "@/lib/plaid/webhook";

const body = JSON.stringify({ webhook_type: "TRANSACTIONS" });
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

let privateKey: CryptoKey;
let jwk: object;
let nextKid = 0;

async function sign(input: { kid: string; ageSeconds?: number; hash?: string }) {
  const issuedAt = Math.floor(Date.now() / 1000) - (input.ageSeconds ?? 0);
  return new SignJWT({ request_body_sha256: input.hash ?? sha256(body) })
    .setProtectedHeader({ alg: "ES256", kid: input.kid })
    .setIssuedAt(issuedAt)
    .sign(privateKey);
}

describe("verifyPlaidWebhook", () => {
  let kid = "";

  beforeAll(async () => {
    const pair = await generateKeyPair("ES256", { extractable: true });
    privateKey = pair.privateKey;
    jwk = await exportJWK(pair.publicKey);
  });

  beforeEach(() => {
    kid = `key-${(nextKid += 1)}`;
    keyGet.mockReset().mockResolvedValue({ data: { key: { ...jwk, expired_at: null } } });
  });

  it("accepts a fresh, correctly signed webhook and caches its key", async () => {
    expect(await verifyPlaidWebhook(body, await sign({ kid }))).toBe(true);
    expect(await verifyPlaidWebhook(body, await sign({ kid }))).toBe(true);
    expect(keyGet).toHaveBeenCalledTimes(1);
  });

  it("rejects a replayed webhook older than five minutes", async () => {
    expect(await verifyPlaidWebhook(body, await sign({ kid, ageSeconds: 600 }))).toBe(false);
  });

  it("rejects a body that doesn't match the signed hash", async () => {
    expect(await verifyPlaidWebhook(`${body} `, await sign({ kid }))).toBe(false);
  });

  it("rejects a retired key", async () => {
    keyGet.mockResolvedValue({ data: { key: { ...jwk, expired_at: 1 } } });
    expect(await verifyPlaidWebhook(body, await sign({ kid }))).toBe(false);
  });

  it("treats garbage as unauthorized instead of throwing", async () => {
    expect(await verifyPlaidWebhook(body, "not-a-jwt")).toBe(false);
    expect(await verifyPlaidWebhook(body, null)).toBe(false);
  });
});
