import { cache } from "react";

import type { AccessRole } from "@/lib/access/permissions";
import { optionalCsv } from "@/lib/env";
import { prisma } from "@/lib/prisma";

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

/**
 * The owner is set in the environment, so nobody can take it over from inside
 * the app. With a single address in ADMIN_EMAILS there is no doubt who that is,
 * so OWNER_EMAIL is only needed when several people are listed.
 */
export function getOwnerEmail(): string | null {
  const [owner] = optionalCsv("OWNER_EMAIL");
  if (owner) return owner;
  const admins = optionalCsv("ADMIN_EMAILS");
  return admins.length === 1 ? admins[0] : null;
}

/** People who share the owner's workspace, and so see the owner's finances. */
export function getHouseholdEmails(): string[] {
  const owner = getOwnerEmail();
  return [...new Set([...(owner ? [owner] : []), ...optionalCsv("ADMIN_EMAILS")])];
}

export function isHouseholdEmail(email: string | null | undefined): boolean {
  return Boolean(email) && getHouseholdEmails().includes(normalizeEmail(email!));
}

/** What this address may do now, or null when it may not use the app at all. */
export const getAccessRole = cache(
  async (email: string | null | undefined): Promise<AccessRole | null> => {
    if (!email) return null;
    const address = normalizeEmail(email);
    if (address === getOwnerEmail()) return "OWNER";
    // With nobody in charge set up, saved grants must not open the app either.
    if (getHouseholdEmails().length === 0) return null;

    const grant = await prisma.accessGrant.findFirst({
      where: { email: address, revokedAt: null },
      select: { role: true },
    });
    if (grant) return grant.role;
    return isHouseholdEmail(address) ? "MEMBER" : null;
  }
);
