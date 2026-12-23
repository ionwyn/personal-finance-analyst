import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { SessionAppShell } from "@/components/layout/session-app-shell";
import { TimeZoneSync } from "@/components/time-zone-sync";
import { UsageTracker } from "@/components/usage-tracker";
import { appTimeZone, appToday } from "@/lib/app-day";
import { toISODate } from "@/lib/calendar/dates";
import { getDeploymentMode } from "@/lib/env";
import { getSessionTenant } from "@/lib/session";
import { getSyncTargets } from "@/lib/sync/health";
import { isUsageAnalyticsEnabled } from "@/lib/telemetry/usage";
import { inVisitorZone } from "@/lib/visitor-zone";

// The shell (sidebar + topbar) lives here so it stays mounted across navigation
// within /app — only the page content swaps, letting each route's `loading.tsx`
// stream a skeleton into the content area while the slow query resolves.
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { session, isDemo, tenantId } = await getSessionTenant();

  // On the private deployment, never render the app (or fall back to demo data)
  // for an anonymous visitor — send them to sign in. The demo deployment serves
  // the demo tenant to everyone, so it skips this gate.
  if (getDeploymentMode() === "private" && !session?.user) {
    redirect("/signin");
  }

  // Feeds the command palette's "Sync all"; the demo shell never offers it.
  const [syncTargets, trackUsage] =
    !isDemo && tenantId
      ? await Promise.all([getSyncTargets(tenantId), isUsageAnalyticsEnabled(tenantId)])
      : [undefined, false];

  const { zone, day } = await inVisitorZone(() => ({
    zone: appTimeZone(),
    day: toISODate(appToday()),
  }));

  return (
    <SessionAppShell session={session} isDemo={isDemo} syncTargets={syncTargets}>
      <TimeZoneSync zone={zone} day={day} />
      {trackUsage ? <UsageTracker /> : null}
      {children}
    </SessionAppShell>
  );
}
