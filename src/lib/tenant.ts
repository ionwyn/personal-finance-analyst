import { cache } from "react";
import { TenantKind } from "@prisma/client";

import { isHouseholdEmail } from "@/lib/access/access";
import type { AccessRole } from "@/lib/access/permissions";
import { getDeploymentMode } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import type { AppSession } from "@/lib/session";

export const DEMO_TENANT_SLUG = "demo";
/** The owner's workspace, shared with the people in ADMIN_EMAILS. */
export const PERSONAL_TENANT_SLUG = "personal";

/**
 * The app has a single SnapTrade login, set in the environment, and it reaches the
 * owner's brokerage accounts. A sync from any other workspace would copy them there.
 */
export function ownsBrokerageLogin(tenant: { slug: string }) {
  return tenant.slug === PERSONAL_TENANT_SLUG;
}

/** People who share the owner's workspace can use it, but deleting it is up to the owner. */
export function mayCloseWorkspace(role: AccessRole, tenant: { slug: string }) {
  return tenant.slug !== PERSONAL_TENANT_SLUG || role === "OWNER";
}

/** The workspace of someone who doesn't share the owner's. */
export const ownWorkspaceSlug = (userId: string) => `user-${userId}`;

export async function getOrCreateDemoTenant() {
  return prisma.tenant.upsert({
    where: { slug: DEMO_TENANT_SLUG },
    update: {},
    create: {
      slug: DEMO_TENANT_SLUG,
      name: "Sandbox Demo",
      kind: TenantKind.DEMO,
    },
  });
}

/** Only one workspace holds the owner's finances; everyone else gets their own. */
function workspaceFor(user: { id: string; email: string | null }) {
  return isHouseholdEmail(user.email)
    ? { slug: PERSONAL_TENANT_SLUG, name: "Personal" }
    : { slug: ownWorkspaceSlug(user.id), name: "Personal" };
}

/**
 * The workspace this person belongs in. Worked out from their email each time
 * instead of trusting the saved link: someone moved from ADMIN_EMAILS to a team
 * role must lose sight of the owner's finances, not keep it. Nothing is deleted,
 * so moving them back restores what they saw before.
 *
 * Cached per request: the session callback and the page both need it.
 */
export const getUserTenant = cache(async (userId: string) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { tenant: true },
  });
  if (!user) return null;

  const { slug, name } = workspaceFor(user);
  if (user.tenant?.slug === slug) return user.tenant;

  const tenant = await prisma.tenant.upsert({
    where: { slug },
    // Changes nothing, but it can't be empty: Prisma then looks first and inserts
    // after, and two requests arriving together would both try to create it.
    update: { slug },
    create: { slug, name, kind: TenantKind.PERSONAL },
  });
  await prisma.user.update({ where: { id: userId }, data: { tenantId: tenant.id } });
  return tenant;
});

export async function resolveSessionTenant(session: AppSession | null): Promise<{
  tenantSlug: string;
  tenantId: string | undefined;
  isDemo: boolean;
}> {
  // Public demo deployment: everyone is served the demo tenant, regardless of
  // session. This DB holds only sandbox data, so there is nothing real to leak.
  if (getDeploymentMode() === "demo") {
    const demoTenant = await prisma.tenant.findUnique({ where: { slug: DEMO_TENANT_SLUG } });
    return {
      tenantSlug: DEMO_TENANT_SLUG,
      tenantId: demoTenant?.id,
      isDemo: true,
    };
  }

  // Private deployment: only an authenticated user resolves to a real tenant.
  if (session?.user?.id) {
    const tenant = await getUserTenant(session.user.id);
    return {
      tenantSlug: tenant?.slug ?? "",
      tenantId: tenant?.id,
      isDemo: false,
    };
  }

  // Anonymous on the private deployment: fail closed. No demo fallback, no slug
  // that matches a tenant, so any query keyed on this resolves to zero rows.
  // Callers (the /app layout, the export route) must gate before reaching here.
  return {
    tenantSlug: "",
    tenantId: undefined,
    isDemo: false,
  };
}
