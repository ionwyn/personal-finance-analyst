import type { Metadata } from "next";
import { redirect } from "next/navigation";

import {
  SettingsShell,
  type SettingsConnections,
} from "@/components/features/settings/settings-shell";
import { getSecurityOverview } from "@/lib/auth/overview";
import { getAuthSettings } from "@/lib/auth/settings";
import { getCalendarSettings } from "@/lib/calendar/get-calendar-settings";
import { getDashboardData } from "@/lib/analytics";
import { getSettingsData } from "@/lib/cycles/getSettings";
import { getNotificationOverview } from "@/lib/notifications/devices";
import { getSession } from "@/lib/session";
import { getSyncRuns } from "@/lib/settings/getSyncRuns";
import { getUserTenant, mayCloseWorkspace } from "@/lib/tenant";
import { inVisitorZone } from "@/lib/visitor-zone";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const session = await getSession();
  if (!session?.user?.id) redirect("/signin");

  const tenant = await getUserTenant(session.user.id);
  if (!tenant) redirect("/signin");

  const [data, calendarSettings, dashboard, syncRuns, security, notifications] = await Promise.all([
    inVisitorZone(() => getSettingsData(tenant.id)),
    inVisitorZone(() => getCalendarSettings(tenant.id)),
    inVisitorZone(() => getDashboardData(tenant.slug)),
    getSyncRuns(tenant.id),
    inVisitorZone(() => getSecurityOverview(session)),
    getNotificationOverview(session.user.id),
  ]);

  const connections: SettingsConnections = {
    items: dashboard.institutions.map((i) => ({
      id: i.id,
      name: i.institutionName,
      status: i.status,
      lastSyncAt: i.lastSyncAt,
      accountCount: i.accounts.length,
      disconnectsAt: i.disconnectsAt,
      hasNewAccounts: i.hasNewAccounts,
    })),
    brokerages: dashboard.investments.connections.map((c) => ({
      id: c.id,
      name: c.institution,
      status: c.status,
      lastSyncAt: c.lastSyncAt,
      accountCount: c.accountCount,
    })),
  };

  return (
    <>
      <SettingsShell
        data={data}
        calendarSettings={calendarSettings}
        syncRuns={syncRuns}
        connections={connections}
        security={security}
        notifications={notifications}
        offlineOwner={{
          userId: session.user.id,
          passkeyDomain: getAuthSettings().passkeyDomain,
        }}
        isDemo={false}
        mayClose={mayCloseWorkspace(session.user.role, tenant)}
      />
    </>
  );
}
