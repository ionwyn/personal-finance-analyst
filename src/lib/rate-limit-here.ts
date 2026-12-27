import { NextResponse } from "next/server";

import { clientAddress } from "@/lib/client-address";

/**
 * Counting in this copy of the server's own memory. It's instant, but another copy doesn't
 * see it and it's gone after a restart. `rate-limit.ts` counts for all of them together.
 */

export type RateLimitOptions = {
  keyPrefix: string;
  limit: number;
  windowMs: number;
};
export type Count = { count: number; resetAt: number };

const counts = new Map<string, Count>();

function forgetExpired(now: number) {
  if (counts.size < 1000) return;
  for (const [key, { resetAt }] of counts) {
    if (resetAt <= now) counts.delete(key);
  }
}

export function countHere(key: string, windowMs: number, now = Date.now()): Count {
  forgetExpired(now);
  const current = counts.get(key);
  const next =
    current && current.resetAt > now
      ? { ...current, count: current.count + 1 }
      : { count: 1, resetAt: now + windowMs };
  counts.set(key, next);
  return next;
}

export const requestKey = (request: Request, { keyPrefix }: RateLimitOptions) =>
  `${keyPrefix}:${clientAddress(request.headers) ?? "unknown"}`;

/** The refusal, or null when this is still within the limit. */
export function refuseOver(limit: number, { count, resetAt }: Count, now = Date.now()) {
  if (count <= limit) return null;
  const seconds = Math.max(1, Math.ceil((resetAt - now) / 1000));
  return NextResponse.json(
    { error: "Too many requests. Wait a moment, then try again." },
    {
      status: 429,
      headers: {
        "Retry-After": String(seconds),
        "X-RateLimit-Limit": String(limit),
        "X-RateLimit-Remaining": "0",
        "X-RateLimit-Reset": String(Math.ceil(resetAt / 1000)),
      },
    }
  );
}

/** For `proxy.ts`, which runs before every request and can't wait for the database. */
export function rateLimitHere(request: Request, options: RateLimitOptions) {
  return refuseOver(options.limit, countHere(requestKey(request, options), options.windowMs));
}
