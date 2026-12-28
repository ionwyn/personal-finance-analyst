import type { Metadata } from "next";

import { LinkBrokerageFirst } from "@/components/shared/link-first";
import { ContributionView } from "@/components/features/investments/contribution-view";
import { getPortfolioContributionData } from "@/lib/investments/analytics";
import { hasBrokerage } from "@/lib/linked";
import { getSessionTenant } from "@/lib/session";
import { ownsBrokerageLogin } from "@/lib/tenant";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Contribution" };

export default async function ContributionPage() {
  const { tenantId, tenantSlug, isDemo } = await getSessionTenant();
  if (!(await hasBrokerage(tenantId))) {
    const canLink = !isDemo && ownsBrokerageLogin({ slug: tenantSlug });
    return <LinkBrokerageFirst page="Contribution" canLink={canLink} />;
  }
  const contributions = await getPortfolioContributionData(tenantId);

  return <ContributionView contributions={contributions} />;
}
