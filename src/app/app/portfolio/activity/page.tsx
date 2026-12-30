import type { Metadata } from "next";

import { LinkBrokerageFirst } from "@/components/shared/link-first";
import { ActivityView } from "@/components/features/investments/activity-view";
import { loadActivities } from "@/lib/investments/activities-loader";
import { loadInvestmentConnectionSummary } from "@/lib/investments/loader";
import { hasBrokerage } from "@/lib/linked";
import { getSessionTenant } from "@/lib/session";
import { ownsBrokerageLogin } from "@/lib/tenant";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Investment Activity" };

export default async function ActivityPage() {
  const { tenantId, tenantSlug, isDemo } = await getSessionTenant();
  if (!(await hasBrokerage(tenantId))) {
    const canLink = !isDemo && ownsBrokerageLogin({ slug: tenantSlug });
    return <LinkBrokerageFirst page="Activity" canLink={canLink} />;
  }

  const [activities, investmentConnections] = await Promise.all([
    loadActivities(tenantId),
    loadInvestmentConnectionSummary(tenantId),
  ]);

  return (
    <ActivityView
      rows={activities.rows}
      totalRowCount={activities.totalRowCount}
      cappedAt={activities.cappedAt}
      accountOptions={activities.accountOptions}
      connections={investmentConnections.connections}
      lastSyncAt={investmentConnections.lastSyncAt}
    />
  );
}
