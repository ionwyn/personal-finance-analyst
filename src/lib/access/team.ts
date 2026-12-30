import { setTimeout as wait } from "node:timers/promises";

import { Prisma } from "@prisma/client";

import {
  getAccessRole,
  getHouseholdEmails,
  getOwnerEmail,
  isHouseholdEmail,
  normalizeEmail,
} from "@/lib/access/access";
import { assignableRoles, mayInvite, type AccessRole } from "@/lib/access/permissions";
import { deletionDate, disconnectPerson } from "@/lib/access/leaving";
import { createSetupLink, INVITE_HOURS } from "@/lib/auth/enrollment";
import { recordAuthEvent } from "@/lib/auth/events";
import { endSignIns } from "@/lib/auth/passkeys";
import { endPlaidAccess } from "@/lib/plaid/disconnect";
import { prisma } from "@/lib/prisma";

/** The signed-in person making a change. */
export type Actor = { email: string; role: AccessRole };

export type TeamError =
  | "forbidden"
  | "not-found"
  | "self"
  | "owner"
  | "exists"
  | "has-passkey"
  | "has-data";
type Refusal = { ok: false; reason: TeamError };
export type TeamResult = { ok: true } | Refusal;

const refuse = (reason: TeamError): Refusal => ({ ok: false, reason });

const ATTEMPTS = 5;

/** The database found the conflict during a query, or only when saving at the end. */
const isConflict = (error: unknown) =>
  (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") ||
  (error instanceof Error && error.message === "TransactionWriteConflict");

/**
 * Serializable, so two people changing the same grant can't both act on the old role. The
 * database then turns one of them away, sometimes over an unrelated change, so try again.
 * After a short wait of random length, or those turned away together would collide again.
 */
async function inTransaction(
  run: (tx: Prisma.TransactionClient) => Promise<TeamResult>
): Promise<TeamResult> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await prisma.$transaction(run, { isolationLevel: "Serializable" });
    } catch (error) {
      if (!isConflict(error) || attempt === ATTEMPTS) throw error;
      await wait(Math.random() * 25 * attempt);
    }
  }
}

export async function grantAccess(
  actor: Actor,
  input: { email: string; role: AccessRole }
): Promise<TeamResult> {
  const email = normalizeEmail(input.email);
  if (!assignableRoles(actor.role).includes(input.role)) return refuse("forbidden");
  if (email === getOwnerEmail()) return refuse("owner");
  if (email === normalizeEmail(actor.email)) return refuse("self");

  return inTransaction(async (tx) => {
    const existing = await tx.accessGrant.findUnique({ where: { email } });
    if (existing && !existing.revokedAt) return refuse("exists");

    const data = {
      role: input.role,
      invitedBy: normalizeEmail(actor.email),
      revokedAt: null,
      deleteAfter: null,
    };
    await tx.accessGrant.upsert({ where: { email }, create: { email, ...data }, update: data });
    await tx.accessAudit.create({
      data: {
        action: "GRANTED",
        actorEmail: normalizeEmail(actor.email),
        targetEmail: email,
        toRole: input.role,
      },
    });
    return { ok: true };
  });
}

/**
 * `role: null` takes access away. Their banks are disconnected at once, and the daily job
 * deletes their data when `deleteAfter` has passed.
 */
export async function updateAccess(
  actor: Actor,
  grantId: string,
  role: AccessRole | null
): Promise<TeamResult> {
  const allowed = assignableRoles(actor.role);

  const result = await inTransaction(async (tx) => {
    const grant = await tx.accessGrant.findFirst({ where: { id: grantId, revokedAt: null } });
    if (!grant) return refuse("not-found");
    if (grant.email === normalizeEmail(actor.email)) return refuse("self");
    // Both ends matter: an admin may not demote another admin to a role they do control.
    if (!allowed.includes(grant.role) || (role && !allowed.includes(role))) {
      return refuse("forbidden");
    }
    if (role === grant.role) return { ok: true };

    const keepsAccess = isHouseholdEmail(grant.email);
    await tx.accessGrant.update({
      where: { id: grant.id },
      data: role
        ? { role }
        : { revokedAt: new Date(), deleteAfter: keepsAccess ? null : deletionDate() },
    });
    await tx.accessAudit.create({
      data: {
        action: role ? "ROLE_CHANGED" : "REVOKED",
        actorEmail: normalizeEmail(actor.email),
        targetEmail: grant.email,
        fromRole: grant.role,
        toRole: role,
      },
    });
    // Access is checked on every request; this also clears the leftover sign-ins.
    if (!role && !keepsAccess) {
      const person = { email: { equals: grant.email, mode: "insensitive" as const } };
      await endSignIns(tx, person);
      await tx.pushDevice.deleteMany({ where: { user: person } });
      await disconnectPerson(tx, grant.email);
    }
    return { ok: true };
  });
  if (result.ok && !role) await endPlaidAccess();
  return result;
}

/**
 * A link that lets someone create their first passkey. Never for an account that is
 * already in use: whoever makes the link could open it and see that person's finances.
 */
export async function createInvite(
  actor: Actor,
  address: string
): Promise<{ ok: true; url: string } | Refusal> {
  const email = normalizeEmail(address);
  if (email === normalizeEmail(actor.email)) return refuse("self");

  const role = await getAccessRole(email);
  if (!role) return refuse("not-found");
  const sharesWorkspace = isHouseholdEmail(email);
  if (!mayInvite(actor.role, { role, sharesWorkspace })) return refuse("forbidden");

  const user = await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { id: true, tenantId: true, _count: { select: { passkeys: true } } },
  });
  if (user?._count.passkeys) return refuse("has-passkey");
  // From before passkeys, or restored from a backup.
  if (user?.tenantId && !sharesWorkspace) {
    const linked = { where: { tenantId: user.tenantId } };
    const [banks, brokerages] = await Promise.all([
      prisma.plaidItem.count(linked),
      prisma.snapTradeConnection.count(linked),
    ]);
    if (banks + brokerages > 0) return refuse("has-data");
  }

  const link = await createSetupLink(email, INVITE_HOURS * 60);
  if (!link) return refuse("not-found");
  await prisma.accessAudit.create({
    data: {
      action: "INVITED",
      actorEmail: normalizeEmail(actor.email),
      targetEmail: email,
      toRole: role,
    },
  });
  await recordAuthEvent("SETUP_LINK_CREATED", { userId: link.userId });
  return { ok: true, url: link.url };
}

export type TeamMember = {
  /** Null for people set in the environment, who can't be changed here. */
  grantId: string | null;
  email: string;
  name: string | null;
  role: AccessRole;
  sharesWorkspace: boolean;
  hasPasskey: boolean;
};

export async function getTeam() {
  const household = getHouseholdEmails();
  const owner = getOwnerEmail();
  const [grants, leaving, audit] = await Promise.all([
    prisma.accessGrant.findMany({ where: { revokedAt: null }, orderBy: { createdAt: "asc" } }),
    prisma.accessGrant.findMany({
      where: { revokedAt: { not: null }, deleteAfter: { not: null } },
      orderBy: { deleteAfter: "asc" },
    }),
    prisma.accessAudit.findMany({ orderBy: { createdAt: "desc" }, take: 20 }),
  ]);

  const emails = [...new Set([...household, ...grants.map((grant) => grant.email)])];
  const users = await prisma.user.findMany({
    where: { email: { in: emails, mode: "insensitive" } },
    select: { email: true, name: true, _count: { select: { passkeys: true } } },
  });
  const byEmail = new Map(users.map((user) => [normalizeEmail(user.email ?? ""), user]));

  const members = emails.map((email): TeamMember => {
    const grant = grants.find((candidate) => candidate.email === email);
    const isOwner = email === owner;
    return {
      grantId: isOwner ? null : (grant?.id ?? null),
      email,
      name: byEmail.get(email)?.name ?? null,
      role: isOwner ? "OWNER" : (grant?.role ?? "MEMBER"),
      sharesWorkspace: household.includes(email),
      hasPasskey: Boolean(byEmail.get(email)?._count.passkeys),
    };
  });

  return {
    members,
    /** Removed, with their data still here for now. */
    leaving: leaving.flatMap(({ email, deleteAfter }) =>
      deleteAfter && !household.includes(email)
        ? [{ email, deleteAfter: deleteAfter.toISOString() }]
        : []
    ),
    audit: audit.map((entry) => ({ ...entry, createdAt: entry.createdAt.toISOString() })),
  };
}

export type Team = Awaited<ReturnType<typeof getTeam>>;
