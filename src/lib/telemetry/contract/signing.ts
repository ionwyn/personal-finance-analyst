import { createHash, createHmac, timingSafeEqual } from "node:crypto";

// ─── Signed requests between the app and the event platform ─────────────────
// The key itself is never sent, so it can't leak through a log or a proxy. Server
// only: unlike the rest of this folder, the browser never loads this file.

export const SIGNATURE_HEADERS = {
  client: "x-telemetry-client",
  time: "x-telemetry-time",
  signature: "x-telemetry-signature",
} as const;

/** A copied request stops working after this. */
const VALID_FOR_MS = 5 * 60 * 1000;

type Signed = { method: string; path: string; body: string; client: string; time: string };

function signatureOf(key: string, { method, path, body, client, time }: Signed) {
  const digest = createHash("sha256").update(body).digest("hex");
  return createHmac("sha256", key)
    .update([client, time, method.toUpperCase(), path, digest].join("\n"))
    .digest("hex");
}

/** `path` includes the query string. */
export function signRequest(
  key: string,
  request: { method: string; path: string; body?: string; client: string },
  now = Date.now()
): Record<string, string> {
  const signed = { ...request, body: request.body ?? "", time: String(now) };
  return {
    [SIGNATURE_HEADERS.client]: signed.client,
    [SIGNATURE_HEADERS.time]: signed.time,
    [SIGNATURE_HEADERS.signature]: signatureOf(key, signed),
  };
}

export function verifyRequest(key: string, request: Signed, signature: string, now = Date.now()) {
  const age = Math.abs(now - Number(request.time));
  if (!Number.isFinite(age) || age > VALID_FOR_MS) return false;
  const expected = Buffer.from(signatureOf(key, request));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
