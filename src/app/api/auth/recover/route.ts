import { NextResponse } from "next/server";
import { z } from "zod";

import { getAccessRole } from "@/lib/access/access";
import { issueTicket } from "@/lib/auth/enrollment";
import { recordAuthEvent } from "@/lib/auth/events";
import { findRecoveryCodeOwner, hasTooManyRecoveryFailures } from "@/lib/auth/recovery";
import { authSettingsProblem } from "@/lib/auth/settings";
import { setTicketCookie } from "@/lib/auth/ticket-cookie";
import { clientAddress } from "@/lib/client-address";
import { parseJson } from "@/lib/http";
import { validateRequestOrigin } from "@/lib/origin";

const recoverSchema = z.object({ code: z.string().min(1).max(100) }).strict();

/** A recovery code opens nothing by itself. It only allows creating a new passkey. */
export async function POST(request: Request) {
  if (authSettingsProblem()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;

  const { headers } = request;
  if (await hasTooManyRecoveryFailures(clientAddress(headers))) {
    return NextResponse.json(
      { error: "Too many tries. Wait 15 minutes, then try again." },
      { status: 429 }
    );
  }

  const body = await parseJson(request, recoverSchema);
  if ("error" in body) return body.error;

  const owner = await findRecoveryCodeOwner(body.data.code);
  if (!owner || !(await getAccessRole(owner.email))) {
    await recordAuthEvent("RECOVERY_FAILED", { headers });
    return NextResponse.json(
      { error: "That code isn't right, or it was already used." },
      { status: 400 }
    );
  }

  const token = await issueTicket(owner.id, "RECOVERY");
  return setTicketCookie(NextResponse.json({ ok: true }), token);
}
