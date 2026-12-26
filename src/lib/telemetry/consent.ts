import { randomUUID } from "node:crypto";

import type { Prisma, TelemetryIdentity } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { POLICY_VERSION } from "@/lib/telemetry/contract/events";

// ─── Permission to record usage ─────────────────────────────────────────────
// Off until a person says yes. Every write of a usage event goes through
// `getActorId`, so this file is the one place that decides.

export const CONSENT_SOURCES = ["settings", "invitation"] as const;
export type ConsentSource = (typeof CONSENT_SOURCES)[number];

export type Consent = {
  enabled: boolean;
  /** They haven't answered the question as it now stands. */
  invite: boolean;
};

/**
 * A yes covers only what the person was told at the time. When POLICY_VERSION goes
 * up, tracking stops for them until they agree again. A no stays a no, so nobody
 * who declined is asked a second time.
 */
export function readConsent(
  identity: Pick<TelemetryIdentity, "enabled" | "policyVersion"> | null
): Consent {
  if (!identity) return { enabled: false, invite: true };
  if (!identity.enabled) return { enabled: false, invite: false };
  const current = identity.policyVersion === POLICY_VERSION;
  return { enabled: current, invite: !current };
}

export async function getConsent(userId: string): Promise<Consent> {
  return readConsent(await prisma.telemetryIdentity.findUnique({ where: { userId } }));
}

/** The id to record this person's events under, or null when they haven't agreed. */
export async function getActorId(userId: string): Promise<string | null> {
  const identity = await prisma.telemetryIdentity.findUnique({ where: { userId } });
  return identity && readConsent(identity).enabled ? identity.actorId : null;
}

export async function setConsent(userId: string, enabled: boolean, source: ConsentSource) {
  const decision = { enabled, policyVersion: POLICY_VERSION };
  await prisma.$transaction([
    prisma.telemetryIdentity.upsert({
      where: { userId },
      create: { userId, ...decision },
      // Whoever starts over also gets tips again.
      update: enabled ? decision : { ...decision, tipsOffAt: null },
    }),
    prisma.telemetryConsentLog.create({
      data: {
        userId,
        action: enabled ? "ENABLED" : "DISABLED",
        policyVersion: POLICY_VERSION,
        source,
      },
    }),
  ]);
}

/**
 * Deletes one person's own events and gives them a new id. Null when they were never asked
 * about tracking.
 */
export async function eraseOwnUsage(
  tx: Prisma.TransactionClient,
  userId: string,
  source: "settings" | "workspace-closed"
): Promise<number | null> {
  // Locks the row, which waits for any batch being saved under the old id. A batch
  // arriving later still has that id, which the foreign key then rejects.
  const [identity] = await tx.$queryRaw<{ actorId: string }[]>`
    SELECT "actorId" FROM "TelemetryIdentity" WHERE "userId" = ${userId} FOR UPDATE`;
  if (!identity) return null;

  const own = await tx.usageEvent.deleteMany({ where: { actorId: identity.actorId } });
  await tx.telemetryIdentity.update({ where: { userId }, data: { actorId: randomUUID() } });
  if (own.count > 0) {
    // The event platform may hold copies, or be receiving them right now.
    await tx.telemetryErasure.create({ data: { actorId: identity.actorId } });
  }
  await tx.telemetryConsentLog.create({
    data: { userId, action: "ERASED", policyVersion: POLICY_VERSION, source },
  });
  return own.count;
}

/**
 * Deletes everything recorded about this person and gives them a new id, so nothing
 * recorded later can be matched to anything from before. Their on/off choice stays.
 * Also deletes the workspace's events from before tracking was per person, since
 * some of those may be theirs.
 */
export async function eraseUsage(userId: string, tenantId: string): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const older = await tx.usageEvent.deleteMany({ where: { tenantId, actorId: null } });
    return older.count + ((await eraseOwnUsage(tx, userId, "settings")) ?? 0);
  });
}

/** Everything held about how this person uses the app, for them to download. */
export async function exportUsage(userId: string, tenantId: string) {
  const event = {
    id: true,
    name: true,
    path: true,
    props: true,
    occurredAt: true,
    device: true,
    sessionId: true,
    seq: true,
  } as const;
  const [identity, decisions, olderWorkspaceEvents] = await Promise.all([
    prisma.telemetryIdentity.findUnique({
      where: { userId },
      select: {
        actorId: true,
        enabled: true,
        policyVersion: true,
        tipsOffAt: true,
        events: { select: event, orderBy: [{ occurredAt: "asc" }, { seq: "asc" }] },
      },
    }),
    prisma.telemetryConsentLog.findMany({
      where: { userId },
      select: { action: true, policyVersion: true, source: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.usageEvent.findMany({
      where: { tenantId, actorId: null },
      select: event,
      orderBy: { occurredAt: "asc" },
    }),
  ]);
  const { events = [], ...you } = identity ?? {};
  return {
    format: "usage-export",
    version: 2,
    exportedAt: new Date(),
    you: identity ? you : null,
    decisions,
    events,
    olderWorkspaceEvents,
  };
}
