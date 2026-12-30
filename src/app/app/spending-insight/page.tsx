import type { Metadata } from "next";

import { SpendingInsightView } from "@/components/features/spending-insight/spending-insight-view";
import { LinkBankFirst } from "@/components/shared/link-first";
import { hasBankAccount } from "@/lib/linked";
import { getSpendingInsight } from "@/lib/spending/getSpendingInsight";
import { getSessionTenant } from "@/lib/session";
import { inVisitorZone } from "@/lib/visitor-zone";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Spending Insight" };

export default async function SpendingInsightPage() {
  const { tenantId, isDemo } = await getSessionTenant();

  if (!tenantId || !(await hasBankAccount(tenantId))) {
    return (
      <LinkBankFirst
        page="Spending Insight"
        heading="Link the accounts you spend from"
        canLink={!isDemo}
      >
        Then this page shows where your money went, category by category, and what changed since
        last month.
      </LinkBankFirst>
    );
  }

  const [mtd, ytd] = await inVisitorZone(() =>
    Promise.all([getSpendingInsight(tenantId, "MTD"), getSpendingInsight(tenantId, "YTD")])
  );

  return <SpendingInsightView mtd={mtd} ytd={ytd} />;
}
