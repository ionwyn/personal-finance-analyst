import type { Metadata } from "next";

import { LinkBrokerageFirst } from "@/components/shared/link-first";
import { InvestmentsView } from "@/components/features/investments/investments-view";
import { getInvestmentDashboardData } from "@/lib/investments/analytics";
import { getPortfolioPulse } from "@/lib/investments/markets-loader";
import { hasBrokerage } from "@/lib/linked";
import { getSessionTenant } from "@/lib/session";
import { ownsBrokerageLogin } from "@/lib/tenant";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Portfolio" };

export default async function PortfolioPage() {
  const { tenantId, tenantSlug, isDemo } = await getSessionTenant();
  if (!(await hasBrokerage(tenantId))) {
    const canLink = !isDemo && ownsBrokerageLogin({ slug: tenantSlug });
    return <LinkBrokerageFirst page="Portfolio" canLink={canLink} />;
  }
  const [data, pulse] = await Promise.all([
    getInvestmentDashboardData(tenantId),
    getPortfolioPulse(tenantId),
  ]);

  return <InvestmentsView data={data} pulse={pulse} />;
}
