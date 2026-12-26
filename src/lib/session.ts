import { cache } from "react";
import { headers } from "next/headers";

import { getAccessRole } from "@/lib/access/access";
import type { AccessRole } from "@/lib/access/permissions";
import { getAuth } from "@/lib/auth/auth";
import { FRESH_MS, IDLE_MS } from "@/lib/auth/limits";
import { authSettingsProblem } from "@/lib/auth/settings";
import { getDeploymentMode } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { getUserTenant, resolveSessionTenant } from "@/lib/tenant";

export type SessionUser = {
  id: string;
  role: AccessRole;
  tenantId?: string;
  tenantSlug?: string;
  name?: string | null;
  email?: string | null;
};

export type AppSession = {
  id: string;
  user: SessionUser;
  /** Whether a passkey was used in the last few minutes. */
  isFresh: boolean;
  /** Milliseconds until the app locks, if nothing more happens. */
  locksIn: number;
  /** Milliseconds until this session ends, whatever happens. */
  expiresIn: number;
};

/**
 * Who sent these request headers. The library checks the cookie and the 24-hour limit.
 * The idle limit and the person's access are checked here on every request, and a session
 * that fails either is deleted, so it can't come back.
 */
export async function readSession(requestHeaders: Headers): Promise<AppSession | null> {
  if (getDeploymentMode() === "demo" || authSettingsProblem()) return null;

  const found = await getAuth().api.getSession({ headers: requestHeaders });
  if (!found) return null;
  const { session, user } = found;

  const now = Date.now();
  const lastActive = (session.lastActiveAt ?? session.createdAt).getTime();
  const expiresIn = session.expiresAt.getTime() - now;
  const locksIn = Math.min(lastActive + IDLE_MS - now, expiresIn);
  const role = locksIn > 0 ? await getAccessRole(user.email) : null;
  if (!role) {
    await prisma.authSession.deleteMany({ where: { id: session.id } });
    return null;
  }

  const tenant = await getUserTenant(user.id);
  return {
    id: session.id,
    user: {
      id: user.id,
      role,
      tenantId: tenant?.id,
      tenantSlug: tenant?.slug,
      name: user.name,
      email: user.email,
    },
    isFresh: now - session.createdAt.getTime() < FRESH_MS,
    locksIn,
    expiresIn,
  };
}

/**
 * Who is signed in. Every page and route asks here and nowhere else, so the
 * sign-in library stays out of the rest of the app.
 *
 * Cached per request, like the tenant below: the `/app` layout and the page
 * inside it both need them, and share one lookup.
 */
export const getSession = cache(async () => readSession(await headers()));

export const getSessionTenant = cache(async () => {
  const session = await getSession();
  const tenant = await resolveSessionTenant(session);
  return { session, ...tenant };
});
