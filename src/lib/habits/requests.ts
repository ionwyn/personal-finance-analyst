import { NextResponse } from "next/server";
import { z } from "zod";

import { ACTIONS, SURENESS, VERDICTS } from "@/lib/habits/habits";
import { requireUserTenant } from "@/lib/http";
import { validateRequestOrigin } from "@/lib/origin";
import { rateLimitRequest } from "@/lib/rate-limit";

const symbol = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9.^=-]{0,19}$/, "That doesn't look like a ticker.");

export const switchSchema = z.strictObject({ on: z.boolean() });

export const eventSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("PORTFOLIO_CHECK") }),
  z.strictObject({
    kind: z.literal("RESEARCH"),
    symbol,
    seconds: z.int().min(1).max(86_400),
  }),
]);

export const noteSchema = z.strictObject({
  action: z.enum(ACTIONS),
  symbol: symbol.nullable(),
  reason: z.string().trim().min(1).max(2_000),
  sureness: z.enum(SURENESS),
  reviewInMonths: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12)]),
});
export type NewNote = z.infer<typeof noteSchema>;

export const reviewSchema = z.strictObject({
  verdict: z.enum(VERDICTS),
  lesson: z.string().trim().max(2_000),
});
export type Review = z.infer<typeof reviewSchema>;

/** For every route that changes something. Gives back the person, never just the workspace. */
export async function requirePerson(request: Request) {
  const refused =
    (await rateLimitRequest(request, { keyPrefix: "habits", limit: 120, windowMs: 60_000 })) ??
    validateRequestOrigin(request);
  if (refused) return { error: refused };
  const auth = await requireUserTenant();
  return "error" in auth ? { error: auth.error } : { userId: auth.session.user!.id };
}

export const habitsAreOff = () =>
  NextResponse.json({ error: "Habits are turned off." }, { status: 403 });
