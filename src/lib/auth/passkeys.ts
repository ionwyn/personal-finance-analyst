import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";

/** Ends every way this person is signed in, and any passkey setup they left unfinished. */
export async function endSignIns(
  db: Prisma.TransactionClient,
  where: Prisma.UserWhereInput,
  { exceptSessionId }: { exceptSessionId?: string } = {}
) {
  await db.enrollmentTicket.deleteMany({ where: { user: where } });
  return db.authSession.deleteMany({ where: { user: where, id: { not: exceptSessionId } } });
}

/**
 * Removes a passkey and signs the person out everywhere else, since a lost device may
 * still be signed in. The last one stays, because without it they couldn't get back in.
 */
export async function removePasskey(input: {
  userId: string;
  passkeyId: string;
  sessionId: string;
}): Promise<"removed" | "last" | "not-found"> {
  const { userId, passkeyId, sessionId } = input;

  return prisma.$transaction(async (tx) => {
    // Held until the end, so two removals at once can't leave nothing.
    await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
    const passkeys = await tx.passkey.findMany({ where: { userId }, select: { id: true } });
    if (!passkeys.some(({ id }) => id === passkeyId)) return "not-found";
    if (passkeys.length === 1) return "last";

    await tx.passkey.delete({ where: { id: passkeyId } });
    await endSignIns(tx, { id: userId }, { exceptSessionId: sessionId });
    return "removed";
  });
}
