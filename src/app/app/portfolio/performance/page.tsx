import type { Metadata } from "next";

import { LinkBrokerageFirst } from "@/components/shared/link-first";
import { AnalyticsView } from "@/components/features/analytics/analytics-view";
import { hasBrokerage } from "@/lib/linked";
import { getSessionTenant } from "@/lib/session";
import { ownsBrokerageLogin } from "@/lib/tenant";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Performance" };

// Only the cheap tenant resolution is awaited here; the expensive portfolio
// analytics (TWR/MWR + external profiles) streams inside AnalyticsView's
// <Suspense> boundary so the header paints immediately.
export default async function PerformancePage() {
  const { tenantId, tenantSlug, isDemo } = await getSessionTenant();
  if (!(await hasBrokerage(tenantId))) {
    const canLink = !isDemo && ownsBrokerageLogin({ slug: tenantSlug });
    return <LinkBrokerageFirst page="Performance" canLink={canLink} />;
  }

  return <AnalyticsView tenantId={tenantId} />;
}
