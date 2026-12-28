import type { Metadata } from "next";

import { SpendingInsightView } from "@/components/features/spending-insight/spending-insight-view";
import { getSpendingInsight } from "@/lib/spending/getSpendingInsight";
import { getSessionTenant } from "@/lib/session";
import { inVisitorZone } from "@/lib/visitor-zone";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Spending Insight" };

export default async function SpendingInsightPage() {
  const { tenantId } = await getSessionTenant();

  if (!tenantId) {
    return (
      <section className="empty-state">
        <h2>Nothing here yet</h2>
      </section>
    );
  }

  const [mtd, ytd] = await inVisitorZone(() =>
    Promise.all([getSpendingInsight(tenantId, "MTD"), getSpendingInsight(tenantId, "YTD")])
  );

  return <SpendingInsightView mtd={mtd} ytd={ytd} />;
}
