import { createHash, randomBytes } from "node:crypto";
import type { EnrollmentPurpose } from "@prisma/client";

import { getAccessRole, normalizeEmail } from "@/lib/access/access";
import { getAuthSettings } from "@/lib/auth/settings";
import { prisma } from "@/lib/prisma";

/**
 * Letting someone who isn't signed in create a passkey. A setup link or a recovery
 * code gives them a ticket, and creating the passkey uses it up.
 */

export const TICKET_MINUTES = 15;
/** Links made on the Team page last longer: they wait in someone's messages. */
export const INVITE_HOURS = 24;

/** Plain SHA-256 is enough: everything hashed here is long and random, so it can't be guessed. */
export const hashSecret = (secret: string) => createHash("sha256").update(secret).digest("hex");

/** Makes a ticket and returns its token. The person's earlier ticket stops working. */
export async function issueTicket(
  userId: string,
  purpose: EnrollmentPurpose,
  minutes = TICKET_MINUTES
): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const ticket = {
    tokenHash: hashSecret(token),
    purpose,
    expiresAt: new Date(Date.now() + minutes * 60_000),
  };
  await prisma.enrollmentTicket.upsert({
    where: { userId },
    create: { userId, ...ticket },
    update: ticket,
  });
  return token;
}

/** Whose ticket this is, if it still works and they still have access. */
export async function findTicketHolder(token: string | null | undefined) {
  if (!token) return null;
  const ticket = await prisma.enrollmentTicket.findFirst({
    where: { tokenHash: hashSecret(token), expiresAt: { gt: new Date() } },
    select: { user: { select: { id: true, email: true, name: true } } },
  });
  const user = ticket?.user;
  if (!user?.email || !(await getAccessRole(user.email))) return null;
  return { ...user, email: user.email };
}

/**
 * Uses up a ticket and returns what it was for, or null when it no longer works. Of two
 * attempts at once, only one gets through. Whoever held the account before loses it: every
 * session ends and the recovery code stops working.
 */
export async function redeemTicket(token: string | null, userId: string) {
  if (!token) return null;
  const tokenHash = hashSecret(token);

  return prisma.$transaction(async (tx) => {
    const ticket = await tx.enrollmentTicket.findUnique({ where: { tokenHash } });
    const { count } = await tx.enrollmentTicket.deleteMany({
      where: { tokenHash, userId, expiresAt: { gt: new Date() } },
    });
    if (!ticket || count === 0) return null;
    await tx.authSession.deleteMany({ where: { userId } });
    await tx.recoveryCode.deleteMany({ where: { userId } });
    return ticket.purpose;
  });
}

/** The link the owner sends someone, or opens themself. Only for people who have access. */
export async function createSetupLink(address: string, minutes = TICKET_MINUTES) {
  const email = normalizeEmail(address);
  if (!(await getAccessRole(email))) return null;

  const user =
    (await prisma.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } } })) ??
    (await prisma.user.create({ data: { email } }));
  const token = await issueTicket(user.id, "SETUP", minutes);

  // Browsers never send the part after "#", so the token stays out of logs.
  return { userId: user.id, email, url: `${getAuthSettings().origin}/setup#${token}` };
}
