import { NextResponse } from "next/server";

import { IDLE_MS } from "@/lib/auth/limits";
import { validateRequestOrigin } from "@/lib/origin";
import { prisma } from "@/lib/prisma";
import { getSession, type AppSession } from "@/lib/session";

const answer = (session: AppSession | null, locksIn = session?.locksIn) =>
  session
    ? NextResponse.json({ locksIn }, { headers: { "Cache-Control": "no-store" } })
    : NextResponse.json({ error: "Unauthorized" }, { status: 401 });

/** How long until this session locks. Asking doesn't count as activity. */
export async function GET() {
  return answer(await getSession());
}

/** Someone touched the page, so the hour starts again. The day since signing in doesn't. */
export async function POST(request: Request) {
  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;

  const session = await getSession();
  if (!session) return answer(null);
  await prisma.authSession.updateMany({
    where: { id: session.id },
    data: { lastActiveAt: new Date() },
  });
  return answer(session, Math.min(IDLE_MS, session.expiresIn));
}
