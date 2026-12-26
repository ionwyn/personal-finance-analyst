import type { Prisma } from "@prisma/client";

import { getHouseholdEmails, getOwnerEmail, normalizeEmail } from "@/lib/access/access";
import { assignableRoles, type AccessRole } from "@/lib/access/permissions";
import { endSignIns } from "@/lib/auth/passkeys";
import { prisma } from "@/lib/prisma";

/** The signed-in person making a change. */
export type Actor = { email: string; role: AccessRole };

export type TeamError = "forbidden" | "not-found" | "self" | "owner" | "exists";
export type TeamResult = { ok: true } | { ok: false; reason: TeamError };

const refuse = (reason: TeamError): TeamResult => ({ ok: false, reason });

/** Serializable, so two people changing the same grant can't both act on the old role. */
const inTransaction = (run: (tx: Prisma.TransactionClient) => Promise<TeamResult>) =>
  prisma.$transaction(run, { isolationLevel: "Serializable" });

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

    const data = { role: input.role, invitedBy: normalizeEmail(actor.email), revokedAt: null };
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

/** `role: null` takes access away. */
export async function updateAccess(
  actor: Actor,
  grantId: string,
  role: AccessRole | null
): Promise<TeamResult> {
  const allowed = assignableRoles(actor.role);

  return inTransaction(async (tx) => {
    const grant = await tx.accessGrant.findFirst({ where: { id: grantId, revokedAt: null } });
    if (!grant) return refuse("not-found");
    if (grant.email === normalizeEmail(actor.email)) return refuse("self");
    // Both ends matter: an admin may not demote another admin to a role they do control.
    if (!allowed.includes(grant.role) || (role && !allowed.includes(role))) {
      return refuse("forbidden");
    }
    if (role === grant.role) return { ok: true };

    await tx.accessGrant.update({
      where: { id: grant.id },
      data: role ? { role } : { revokedAt: new Date() },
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
    if (!role && !getHouseholdEmails().includes(grant.email)) {
      await endSignIns(tx, { email: { equals: grant.email, mode: "insensitive" } });
    }
    return { ok: true };
  });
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
  const [grants, audit] = await Promise.all([
    prisma.accessGrant.findMany({ where: { revokedAt: null }, orderBy: { createdAt: "asc" } }),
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
    audit: audit.map((entry) => ({ ...entry, createdAt: entry.createdAt.toISOString() })),
  };
}

export type Team = Awaited<ReturnType<typeof getTeam>>;
