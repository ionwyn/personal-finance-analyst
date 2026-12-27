import { NextResponse } from "next/server";
import { z } from "zod";

import { isPushServer } from "@/lib/notifications/push";
import { validateRequestOrigin } from "@/lib/origin";
import { rateLimitRequest } from "@/lib/rate-limit";
import { getSession } from "@/lib/session";

const endpoint = z.string().max(2_000);
/** A key of exactly this many bytes, the way browsers write it. */
const key = (bytes: number) =>
  z
    .string()
    .regex(/^[\w-]+$/)
    .refine((text) => Buffer.from(text, "base64url").length === bytes);

export const deviceSchema = z.strictObject({
  endpoint: endpoint.refine(isPushServer, "This browser's notifications aren't supported."),
  p256dh: key(65),
  auth: key(16),
});
export const whichDeviceSchema = z.union([
  z.strictObject({ endpoint }),
  z.strictObject({ id: z.string().max(100) }),
]);
export const thisDeviceSchema = z.strictObject({ endpoint });
export const choicesSchema = z
  .strictObject({
    security: z.boolean(),
    bank: z.boolean(),
    lowBalance: z.boolean(),
    doubleCharge: z.boolean(),
    showDetails: z.boolean(),
  })
  .partial();

/** For every route here. Gives back the person, never just the workspace, which others may share. */
export async function requirePerson(request: Request) {
  const refused =
    (await rateLimitRequest(request, {
      keyPrefix: "notifications",
      limit: 30,
      windowMs: 60_000,
    })) ?? validateRequestOrigin(request);
  if (refused) return { error: refused };

  const session = await getSession();
  if (!session) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  return { userId: session.user.id };
}
