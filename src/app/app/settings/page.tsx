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

  const investAccounts = dashboard.investments.accounts;
  const connectionIds = [...new Set(investAccounts.map((a) => a.connectionId))];
  const hasSnaptrade = dashboard.investments.summary.connectionCount > 0;

  const connections: SettingsConnections = {
    items: dashboard.institutions.map((i) => ({
      id: i.id,
      name: i.institutionName,
      status: i.status,
      lastSyncAt: i.lastSyncAt,
      errorCode: i.errorCode,
      accountCount: i.accounts.length,
    })),
    snaptrade: hasSnaptrade
      ? {
          institution: dashboard.investments.summary.institution,
          status: dashboard.investments.summary.status,
          lastSync: dashboard.investments.summary.lastSync,
          accountCount: investAccounts.length,
          connectionId: connectionIds.length === 1 ? connectionIds[0] : null,
        }
      : null,
    hasSnaptrade,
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
