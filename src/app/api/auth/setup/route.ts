import { NextResponse } from "next/server";
import { z } from "zod";

import { findTicketHolder } from "@/lib/auth/enrollment";
import { authSettingsProblem } from "@/lib/auth/settings";
import { readTicketCookie, setTicketCookie } from "@/lib/auth/ticket-cookie";
import { parseJson } from "@/lib/http";
import { validateRequestOrigin } from "@/lib/origin";
import { prisma } from "@/lib/prisma";
import { rateLimitRequest } from "@/lib/rate-limit";
import { readSession } from "@/lib/session";

const setupSchema = z.object({ token: z.string().max(100).optional() }).strict();

/**
 * Checks a setup link and keeps its token in a cookie, out of the page's reach. Without
 * a token, it checks the cookie: after a reload, or coming from a recovery code.
 */
export async function POST(request: Request) {
  if (authSettingsProblem()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const refused =
    validateRequestOrigin(request) ??
    (await rateLimitRequest(request, { keyPrefix: "auth:setup", limit: 10, windowMs: 60_000 }));
  if (refused) return refused;

  const body = await parseJson(request, setupSchema);
  if ("error" in body) return body.error;

  const token = body.data.token ?? readTicketCookie(request.headers);
  const holder = await findTicketHolder(token);
  if (!token || !holder) {
    return NextResponse.json(
      { error: "This link has expired or was already used. Ask for a new one." },
      { status: 400 }
    );
  }

  // The link may be for someone else than whoever is signed in here.
  const session = await readSession(request.headers);
  if (session) await prisma.authSession.deleteMany({ where: { id: session.id } });

  return setTicketCookie(NextResponse.json({ email: holder.email }), token);
}
