import type { AuthEventType } from "@prisma/client";

import { appTimeZone } from "@/lib/app-day";
import { describeDevice } from "@/lib/auth/device";
import { IDLE_MS } from "@/lib/auth/limits";
import { prisma } from "@/lib/prisma";
import type { AppSession } from "@/lib/session";

const RECENT_EVENTS = 20;

const EVENT_LABELS: Record<AuthEventType, string> = {
  SIGNED_IN: "Signed in or confirmed it’s you",
  SIGN_IN_FAILED: "Sign-in failed",
  SIGNED_OUT: "Signed out",
  SIGNED_OUT_EVERYWHERE: "Signed out everywhere",
  PASSKEY_ADDED: "Passkey added",
  PASSKEY_REMOVED: "Passkey removed",
  SETUP_LINK_CREATED: "Setup link made",
  RECOVERY_CODE_CREATED: "Recovery code made",
  RECOVERY_CODE_USED: "Recovery code used",
  RECOVERY_FAILED: "Wrong recovery code",
  DATA_EXPORTED: "Data downloaded",
};

const day = (date: Date) =>
  new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: appTimeZone() }).format(date);

/** Someone's passkeys, and when their recovery code was made. Call it in `inVisitorZone()`. */
export async function getSignInMethods(userId: string) {
  const [code, passkeys] = await Promise.all([
    prisma.recoveryCode.findUnique({ where: { userId }, select: { createdAt: true } }),
    prisma.passkey.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
  ]);
  return {
    codeMadeOn: code && day(code.createdAt),
    passkeys: passkeys.map(({ id, name, createdAt }) => ({
      id,
      name: name ?? "Passkey",
      addedOn: createdAt ? day(createdAt) : "earlier",
    })),
  };
}

/** Everything in Settings → Security, about this person only. */
export async function getSecurityOverview({ id: sessionId, user: { id: userId } }: AppSession) {
  const now = Date.now();
  const [methods, sessions, events] = await Promise.all([
    getSignInMethods(userId),
    prisma.authSession.findMany({
      // One that has locked is deleted when it's next used, so it can still be here.
      where: {
        userId,
        expiresAt: { gt: new Date(now) },
        lastActiveAt: { gt: new Date(now - IDLE_MS) },
      },
      orderBy: { lastActiveAt: "desc" },
    }),
    prisma.authEvent.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: RECENT_EVENTS,
    }),
  ]);
  return {
    ...methods,
    devices: sessions.map((session) => ({
      id: session.id,
      name: describeDevice(session.userAgent),
      isThisOne: session.id === sessionId,
      signedInAt: session.createdAt.toISOString(),
      lastActiveAt: session.lastActiveAt.toISOString(),
    })),
    events: events.map((event) => ({
      id: event.id,
      label: EVENT_LABELS[event.type],
      detail: [event.userAgent && describeDevice(event.userAgent), event.ipAddress]
        .filter(Boolean)
        .join(" · "),
      at: event.createdAt.toISOString(),
    })),
  };
}

export type SecurityOverview = Awaited<ReturnType<typeof getSecurityOverview>>;
export type SignInMethods = Awaited<ReturnType<typeof getSignInMethods>>;
