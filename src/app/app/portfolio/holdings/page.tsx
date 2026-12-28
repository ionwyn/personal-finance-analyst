import type { Metadata } from "next";

import { LinkBrokerageFirst } from "@/components/shared/link-first";
import { HoldingsView } from "@/components/features/investments/holdings-view";
import { getPortfolioHoldingsData } from "@/lib/investments/analytics";
import { hasBrokerage } from "@/lib/linked";
import { getSessionTenant } from "@/lib/session";
import { ownsBrokerageLogin } from "@/lib/tenant";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Holdings" };

export default async function HoldingsPage() {
  const { tenantId, tenantSlug, isDemo } = await getSessionTenant();
  if (!(await hasBrokerage(tenantId))) {
    const canLink = !isDemo && ownsBrokerageLogin({ slug: tenantSlug });
    return <LinkBrokerageFirst page="Holdings" canLink={canLink} />;
  }
  const data = await getPortfolioHoldingsData(tenantId);

  return <HoldingsView data={data} />;
}
