import { NextResponse } from "next/server";
import { z } from "zod";

import { deleteOwnAccount } from "@/lib/access/leaving";
import { parseJson, requireFreshPasskey } from "@/lib/http";
import { validateRequestOrigin } from "@/lib/origin";
import { rateLimitRequest } from "@/lib/rate-limit";

const bodySchema = z.strictObject({ confirm: z.literal("delete") });

/** Deletes the signed-in person's account, and their workspace when it's theirs alone. */
export async function DELETE(request: Request) {
  const refused =
    (await rateLimitRequest(request, {
      keyPrefix: "settings:account",
      limit: 5,
      windowMs: 60_000,
    })) ?? validateRequestOrigin(request);
  if (refused) return refused;

  const auth = await requireFreshPasskey();
  if ("error" in auth) return auth.error;

  const parsed = await parseJson(request, bodySchema);
  if ("error" in parsed) return parsed.error;

  const { id, email } = auth.session.user;
  if (!email || !(await deleteOwnAccount({ id, email }))) {
    return NextResponse.json(
      { error: "The owner's account can't be deleted here." },
      { status: 403 }
    );
  }
  return NextResponse.json({ ok: true });
}
