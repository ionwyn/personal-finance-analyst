import type { Metadata } from "next";

import { BudgetsView } from "@/components/features/budgets/budgets-view";
import { getBudgetGoalData } from "@/lib/budgets/getBudgetGoalData";
import { getSessionTenant } from "@/lib/session";
import { inVisitorZone } from "@/lib/visitor-zone";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Budgets & Goals" };

export default async function BudgetsPage() {
  const { tenantId, isDemo } = await getSessionTenant();

  if (!tenantId) {
    return (
      <section className="empty-state">
        <h2>Nothing here yet</h2>
      </section>
    );
  }

  const data = await inVisitorZone(() => getBudgetGoalData(tenantId));

  return <BudgetsView data={data} canEdit={!isDemo} />;
}
