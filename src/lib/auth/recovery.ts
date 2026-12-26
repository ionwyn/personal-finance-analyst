import { randomBytes } from "node:crypto";

import { hashSecret } from "@/lib/auth/enrollment";
import { prisma } from "@/lib/prisma";

/** Crockford's alphabet: without I, L, O and U, no letter looks like a digit. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const GROUPS = 5;
const GROUP_LENGTH = 5;

/** 25 characters of 5 bits each: 125 random bits, which nobody can guess. */
export function generateRecoveryCode(): string {
  const characters = [...randomBytes(GROUPS * GROUP_LENGTH)].map((byte) => ALPHABET[byte % 32]);
  return Array.from({ length: GROUPS }, (_, group) =>
    characters.slice(group * GROUP_LENGTH, (group + 1) * GROUP_LENGTH).join("")
  ).join("-");
}

/** People type codes back in lower case, with spaces, or with an O for a zero. */
export function normalizeRecoveryCode(typed: string): string {
  return typed
    .toUpperCase()
    .replace(/[IL]/g, "1")
    .replace(/O/g, "0")
    .replace(/[^0-9A-Z]/g, "");
}

const hashCode = (code: string) => hashSecret(normalizeRecoveryCode(code));

/** The only time the code is readable. The one before it stops working, used or not. */
export async function replaceRecoveryCode(userId: string): Promise<string> {
  const code = generateRecoveryCode();
  const row = { codeHash: hashCode(code), createdAt: new Date() };
  await prisma.$transaction([
    prisma.recoveryCode.upsert({ where: { userId }, create: { userId, ...row }, update: row }),
    // Someone may have typed the old code minutes ago and not made their passkey yet.
    prisma.enrollmentTicket.deleteMany({ where: { userId } }),
  ]);
  return code;
}

export async function findRecoveryCodeOwner(typed: string) {
  const row = await prisma.recoveryCode.findUnique({
    where: { codeHash: hashCode(typed) },
    select: { user: { select: { id: true, email: true } } },
  });
  return row?.user ?? null;
}

const MAX_FAILURES = 5;
const FAILURE_WINDOW_MS = 15 * 60_000;

/** Counted in the database, because the app can run as several copies at once. */
export async function hasTooManyRecoveryFailures(ipAddress: string | null) {
  const failures = await prisma.authEvent.count({
    where: {
      type: "RECOVERY_FAILED",
      ipAddress,
      createdAt: { gt: new Date(Date.now() - FAILURE_WINDOW_MS) },
    },
  });
  return failures >= MAX_FAILURES;
}
