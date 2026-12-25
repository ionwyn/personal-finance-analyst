import { notFound, redirect } from "next/navigation";

import { can, type Permission } from "@/lib/access/permissions";
import { getDeploymentMode } from "@/lib/env";
import { getSession } from "@/lib/session";

/**
 * Call this at the top of every page under /admin, not only in the layout: Next.js
 * doesn't run a layout again when moving between its pages. Someone signed in
 * without the permission sees "not found", the same as for a page that isn't there.
 */
export async function requirePagePermission(permission: Permission) {
  if (getDeploymentMode() === "demo") notFound();
  const session = await getSession();
  const { email, role } = session?.user ?? {};
  if (!email || !role) redirect("/signin");
  if (!can(role, permission)) notFound();
  return { session: session!, actor: { email, role } };
}
