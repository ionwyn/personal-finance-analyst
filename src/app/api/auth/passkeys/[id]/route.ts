import { NextResponse } from "next/server";
import { z } from "zod";

import { recordAuthEvent } from "@/lib/auth/events";
import { removePasskey } from "@/lib/auth/passkeys";
import { parseJson, requireFreshPasskey } from "@/lib/http";
import { tellAboutSecurity } from "@/lib/notifications/security";
import { validateRequestOrigin } from "@/lib/origin";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";

type Context = { params: Promise<{ id: string }> };

const gone = () => NextResponse.json({ error: "That passkey is already gone." }, { status: 404 });

const renameSchema = z.strictObject({ name: z.string().trim().min(1).max(60) });

/** Only a label, so this needs no fresh passkey. */
export async function PATCH(request: Request, { params }: Context) {
  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;

  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await parseJson(request, renameSchema);
  if ("error" in body) {
    return NextResponse.json({ error: "Use a name of 1 to 60 characters." }, { status: 400 });
  }
  const { count } = await prisma.passkey.updateMany({
    where: { id: (await params).id, userId: session.user.id },
    data: { name: body.data.name },
  });
  return count ? NextResponse.json({ ok: true }) : gone();
}

export async function DELETE(request: Request, { params }: Context) {
  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;

  const auth = await requireFreshPasskey();
  if ("error" in auth) return auth.error;

  const userId = auth.session.user.id;
  const { id: passkeyId } = await params;
  const result = await removePasskey({ userId, passkeyId, sessionId: auth.session.id });
  if (result === "not-found") return gone();
  if (result === "last") {
    return NextResponse.json(
      { error: "This is your only passkey. Add another one before you remove it." },
      { status: 409 }
    );
  }
  await recordAuthEvent("PASSKEY_REMOVED", { userId, headers: request.headers });
  tellAboutSecurity(userId, "passkey-removed", request.headers);
  return NextResponse.json({ ok: true });
}
