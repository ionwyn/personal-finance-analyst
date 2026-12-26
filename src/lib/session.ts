import { cache } from "react";
import { getServerSession } from "next-auth";

import type { AccessRole } from "@/lib/access/permissions";
import { authOptions } from "@/lib/auth";
import { resolveSessionTenant } from "@/lib/tenant";

export type SessionUser = {
  id: string;
  role: AccessRole;
  tenantId?: string;
  tenantSlug?: string;
  name?: string | null;
  email?: string | null;
  image?: string | null;
};

/** `user` is missing when someone is signed in but no longer has access. */
export type AppSession = { user?: SessionUser };

/**
 * Who is signed in. Every page and route asks here and nowhere else, so the
 * sign-in library stays out of the rest of the app.
 *
 * Cached per request, like the tenant below: the `/app` layout and the page
 * inside it both need them, and share one lookup.
 */
export const getSession = cache((): Promise<AppSession | null> => getServerSession(authOptions));

export const getSessionTenant = cache(async () => {
  const session = await getSession();
  const tenant = await resolveSessionTenant(session);
  return { session, ...tenant };
});
