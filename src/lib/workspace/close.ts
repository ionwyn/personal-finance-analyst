import { normalizeEmail } from "@/lib/access/access";
import { logger, safeError } from "@/lib/logger";
import { queueRevocations, revokePlaidItem } from "@/lib/plaid/disconnect";
import { prisma } from "@/lib/prisma";
import { revokeSnapTradeConnection } from "@/lib/snaptrade/sync";
import { eraseOwnUsage } from "@/lib/telemetry/consent";
import { ownWorkspaceSlug } from "@/lib/tenant";

type Institution = {
  name: string | null;
  revoke: () => Promise<boolean>;
  /** Only banks have a key of their own, which the daily job can try again with. */
  accessTokenEncrypted?: string;
};

/** Asks Plaid and SnapTrade to stop reading. Returns those that didn't confirm. */
async function revokeAll(tenantIds: string[]): Promise<Institution[]> {
  const where = { tenantId: { in: tenantIds } };
  const [banks, brokerages] = await Promise.all([
    prisma.plaidItem.findMany({
      where: { ...where, status: { not: "DISCONNECTED" } },
      select: { id: true, accessTokenEncrypted: true, institutionName: true },
    }),
    prisma.snapTradeConnection.findMany({
      where,
      select: { id: true, snapTradeAuthorizationId: true, brokerageName: true },
    }),
  ]);
  const institutions: Institution[] = [
    ...banks.map((item) => ({
      name: item.institutionName,
      revoke: () => revokePlaidItem(item),
      accessTokenEncrypted: item.accessTokenEncrypted,
    })),
    ...brokerages.map((connection) => ({
      name: connection.brokerageName,
      revoke: () =>
        revokeSnapTradeConnection(connection).then(
          () => true,
          (error) => {
            logger.warn(
              { connectionId: connection.id, error: safeError(error) },
              "snaptrade connection not revoked"
            );
            return false;
          }
        ),
    })),
  ];
  const revoked = await Promise.all(institutions.map(({ revoke }) => revoke()));
  return institutions.filter((_, index) => !revoked[index]);
}

/**
 * Deletes a workspace with everything in it, and the person closing it: their passkeys,
 * sign-in records, usage records and habits. Their access ends too. Anyone they shared the
 * workspace with keeps their own sign-in and habits, and starts again with an empty one.
 *
 * Check `mayCloseWorkspace` first. This can't be undone.
 */
export async function closeWorkspace(
  user: { id: string; email?: string | null },
  tenant: { id: string }
): Promise<{ notRevoked: string[] }> {
  // Someone who came to share the owner's workspace may have left one of their own behind,
  // and nobody could open it once they are gone.
  const tenants = await prisma.tenant.findMany({
    where: { OR: [{ id: tenant.id }, { slug: ownWorkspaceSlug(user.id) }] },
    select: { id: true },
  });
  const tenantIds = tenants.map(({ id }) => id);

  // First, because this needs the access keys that are about to go.
  const notRevoked = await revokeAll(tenantIds);

  await prisma.$transaction(
    async (tx) => {
      await queueRevocations(
        tx,
        notRevoked.flatMap(({ accessTokenEncrypted }) =>
          accessTokenEncrypted ? [{ accessTokenEncrypted }] : []
        )
      );

      // Usage records go with the workspace, so the event platform must drop its copies too.
      const recorded = await tx.telemetryIdentity.findMany({
        where: {
          OR: [{ userId: user.id }, { events: { some: { tenantId: { in: tenantIds } } } }],
        },
        select: { userId: true },
        orderBy: { userId: "asc" },
      });
      for (const { userId } of recorded) await eraseOwnUsage(tx, userId, "workspace-closed");

      await tx.tenant.deleteMany({ where: { id: { in: tenantIds } } });

      const email = user.email && normalizeEmail(user.email);
      const grant = email
        ? await tx.accessGrant.findFirst({ where: { email, revokedAt: null } })
        : null;
      if (email && grant) {
        await tx.accessGrant.update({ where: { id: grant.id }, data: { revokedAt: new Date() } });
        await tx.accessAudit.create({
          data: {
            action: "REVOKED",
            actorEmail: email,
            targetEmail: email,
            fromRole: grant.role,
          },
        });
      }
      await tx.user.delete({ where: { id: user.id } });
    },
    // Years of transactions take longer than the usual five seconds.
    { timeout: 60_000 }
  );

  logger.info({ workspaces: tenantIds.length, notRevoked: notRevoked.length }, "workspace closed");
  return { notRevoked: notRevoked.map(({ name }) => name ?? "An institution") };
}
