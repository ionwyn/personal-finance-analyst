import { createHash, timingSafeEqual } from "node:crypto";

import { decodeProtectedHeader, importJWK, jwtVerify, type JWK, type JWTPayload } from "jose";

import { getPlaidClient } from "@/lib/plaid/client";

// Keys are cached for a day: long enough to skip the lookup on nearly every
// webhook, short enough that a key Plaid retires stops being accepted.
const KEY_TTL_MS = 24 * 60 * 60 * 1000;
const keyCache = new Map<string, { jwk: JWK; fetchedAt: number }>();

async function verificationKey(kid: string): Promise<JWK | null> {
  const cached = keyCache.get(kid);
  if (cached && Date.now() - cached.fetchedAt < KEY_TTL_MS) return cached.jwk;

  const { key } = (await getPlaidClient().webhookVerificationKeyGet({ key_id: kid })).data;
  if (key.expired_at) {
    keyCache.delete(kid);
    return null;
  }
  const jwk = key as JWK;
  keyCache.set(kid, { jwk, fetchedAt: Date.now() });
  return jwk;
}

export async function verifyPlaidWebhook(rawBody: string, signedJwt: string | null) {
  const explicitOptOut = process.env.PLAID_VERIFY_WEBHOOKS === "false";

  if (explicitOptOut) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "PLAID_VERIFY_WEBHOOKS=false is not allowed in production. Configure webhook signing in the Plaid dashboard."
      );
    }
    return true;
  }

  if (!signedJwt) return false;

  // Anyone can post here, so a malformed or badly signed token is an ordinary
  // "no", not a server error.
  let kid: string;
  try {
    const header = decodeProtectedHeader(signedJwt);
    if (header.alg !== "ES256" || !header.kid) return false;
    kid = header.kid;
  } catch {
    return false;
  }

  // A failed key lookup does throw: Plaid retries on a 5xx, but not on a 401.
  const jwk = await verificationKey(kid);
  if (!jwk) return false;

  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(signedJwt, await importJWK(jwk, "ES256"), {
      algorithms: ["ES256"],
      // Plaid's guidance: reject tokens older than five minutes, so a captured
      // webhook can't be replayed later.
      maxTokenAge: "5 min",
    }));
  } catch {
    return false;
  }

  const expectedHash = payload.request_body_sha256;
  if (typeof expectedHash !== "string") return false;

  const actualHash = createHash("sha256").update(rawBody).digest("hex");
  const expected = Buffer.from(expectedHash);
  const actual = Buffer.from(actualHash);

  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
