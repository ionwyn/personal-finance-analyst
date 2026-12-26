import { NextResponse } from "next/server";

import { recordAuthEvent } from "@/lib/auth/events";
import { removePasskey } from "@/lib/auth/passkeys";
import { requireFreshPasskey } from "@/lib/http";
import { validateRequestOrigin } from "@/lib/origin";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;

  const auth = await requireFreshPasskey();
  if ("error" in auth) return auth.error;

  const userId = auth.session.user.id;
  const { id: passkeyId } = await params;
  const result = await removePasskey({ userId, passkeyId, sessionId: auth.session.id });
  if (result === "not-found") {
    return NextResponse.json({ error: "That passkey is already gone." }, { status: 404 });
  }
  if (result === "last") {
    return NextResponse.json(
      { error: "This is your only passkey. Add another one before you remove it." },
      { status: 409 }
    );
  }
  await recordAuthEvent("PASSKEY_REMOVED", { userId, headers: request.headers });
  return NextResponse.json({ ok: true });
}
