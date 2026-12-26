import { AppShell, type AppShellMode } from "@/components/layout/app-shell";
import { SessionGuard } from "@/components/layout/session-guard";
import { BrokerageProvider } from "@/components/layout/workspace-context";
import { can } from "@/lib/access/permissions";
import type { AppSession } from "@/lib/session";
import type { SyncTargets } from "@/lib/sync/health";
import { ownsBrokerageLogin } from "@/lib/tenant";

/**
 * AppShell pre-wired from the session. Demo tenants render without a
 * user (anonymous sidebar); private tenants surface the signed-in user. This
 * keeps the session→sidebar mapping in one place instead of being copy-pasted
 * across every protected page.
 */
export function SessionAppShell({
  session,
  isDemo,
  topbarMeta,
  syncTargets,
  children,
}: {
  session: AppSession | null;
  isDemo: boolean;
  topbarMeta?: { dbSize?: string };
  syncTargets?: SyncTargets;
  children: React.ReactNode;
}) {
  const mode: AppShellMode = isDemo ? "demo" : "private";
  const brokerageAllowed = !isDemo && ownsBrokerageLogin({ slug: session?.user?.tenantSlug ?? "" });
  return (
    <AppShell
      mode={mode}
      isStaff={!isDemo && can(session?.user?.role, "admin:open")}
      topbarMeta={topbarMeta}
      syncTargets={isDemo ? undefined : syncTargets}
      user={
        isDemo
          ? undefined
          : {
              name: session?.user?.name,
              email: session?.user?.email,
              handle: session?.user?.email ?? undefined,
            }
      }
    >
      {session ? <SessionGuard locksIn={session.locksIn} /> : null}
      <BrokerageProvider allowed={brokerageAllowed}>{children}</BrokerageProvider>
    </AppShell>
  );
}
