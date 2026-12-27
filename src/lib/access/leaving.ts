import type { Prisma } from "@prisma/client";

import { getOwnerEmail, isHouseholdEmail, normalizeEmail } from "@/lib/access/access";
import { KEEP_DAYS } from "@/lib/access/permissions";
import { logger, safeError } from "@/lib/logger";
import { disconnectBanks, endPlaidAccess } from "@/lib/plaid/disconnect";
import { prisma } from "@/lib/prisma";
import { ownWorkspaceSlug } from "@/lib/tenant";

/**
 * People leaving: deleting their own account, or losing access. Only someone's own
 * workspace is ever touched here. The owner's, which others can share, never is.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** Years of transactions can go at once. */
const DELETE_TIMEOUT_MS = 60_000;

const byEmail = (email: string) => ({ email: { equals: email, mode: "insensitive" as const } });

/** Stops a removed person's banks from syncing. Follow it with `endPlaidAccess()`. */
export async function disconnectPerson(db: Prisma.TransactionClient, email: string) {
  for (const { id } of await db.user.findMany({ where: byEmail(email), select: { id: true } })) {
    const tenant = await db.tenant.findUnique({ where: { slug: ownWorkspaceSlug(id) } });
    if (tenant) await disconnectBanks(db, tenant.id);
  }
}

/** Deletes a person with everything that is theirs alone. Follow it with `endPlaidAccess()`. */
async function deletePerson(db: Prisma.TransactionClient, userId: string) {
  const identity = await db.telemetryIdentity.findUnique({ where: { userId } });
  // The event platform keeps copies of its own, so it has to be told.
  if (identity) await db.telemetryErasure.create({ data: { actorId: identity.actorId } });

  const tenant = await db.tenant.findUnique({ where: { slug: ownWorkspaceSlug(userId) } });
  if (tenant) {
    await disconnectBanks(db, tenant.id);
    await db.tenant.delete({ where: { id: tenant.id } });
  }
  await db.user.delete({ where: { id: userId } });
}

/** False for the owner: the environment names them, so they'd be let back in straight away. */
export async function deleteOwnAccount(person: { id: string; email: string }): Promise<boolean> {
  const email = normalizeEmail(person.email);
  if (email === getOwnerEmail()) return false;

  await prisma.$transaction(
    async (tx) => {
      await tx.accessGrant.deleteMany({ where: { email } });
      await tx.accessAudit.create({
        data: { action: "ACCOUNT_DELETED", actorEmail: email, targetEmail: email },
      });
      await deletePerson(tx, person.id);
    },
    { timeout: DELETE_TIMEOUT_MS }
  );
  await endPlaidAccess();
  return true;
}

/** Deletes everyone whose 30 days are over. Called by the daily job. */
export async function deleteDeparted(now: Date = new Date()): Promise<number> {
  const overdue = { revokedAt: { not: null }, deleteAfter: { lte: now } };
  const grants = await prisma.accessGrant.findMany({ where: overdue });
  let deleted = 0;

  for (const { id, email } of grants) {
    // ADMIN_EMAILS lets them in again.
    if (isHouseholdEmail(email)) continue;
    try {
      deleted += await prisma.$transaction(
        async (tx) => {
          // Also the check that nobody added them back a moment ago.
          const { count } = await tx.accessGrant.deleteMany({ where: { id, ...overdue } });
          if (count === 0) return 0;
          const users = await tx.user.findMany({ where: byEmail(email), select: { id: true } });
          for (const user of users) await deletePerson(tx, user.id);
          await tx.accessAudit.create({
            data: { action: "DATA_DELETED", actorEmail: "The daily job", targetEmail: email },
          });
          return 1;
        },
        { timeout: DELETE_TIMEOUT_MS }
      );
    } catch (error) {
      // One person's failure mustn't keep the others' data around.
      logger.error(
        { error: safeError(error), grantId: id },
        "a removed person's data is still here"
      );
    }
  }
  return deleted;
}

export const deletionDate = (from: Date = new Date()) =>
  new Date(from.getTime() + KEEP_DAYS * DAY_MS);
