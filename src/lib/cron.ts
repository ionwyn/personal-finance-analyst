import { createHash, timingSafeEqual } from "node:crypto";

/** Compares digests so neither the content nor the length of the secret leaks through timing. */
export function secretsMatch(candidate: string | null | undefined, secret: string): boolean {
  if (!candidate) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(candidate), digest(secret));
}

export function isCronAuthorized(headers: Headers, secret?: string | null) {
  if (!secret) return false;
  const bearer = headers.get("authorization")?.replace(/^Bearer /, "");
  return secretsMatch(bearer, secret) || secretsMatch(headers.get("x-cron-secret"), secret);
}
