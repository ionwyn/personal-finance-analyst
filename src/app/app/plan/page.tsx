import type { Metadata } from "next";

import { PLAN_TABS } from "@/components/features/plan/plan-tabs";
import { PlanView } from "@/components/features/plan/plan-view";
import { getPlanData } from "@/lib/planning/getPlanData";
import { getSessionTenant } from "@/lib/session";
import { inVisitorZone } from "@/lib/visitor-zone";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Planning" };

export default async function PlanPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const [{ tenantId, isDemo }, { tab }] = await Promise.all([getSessionTenant(), searchParams]);

  if (!tenantId) {
    return (
      <section className="empty-state">
        <h2>Nothing here yet</h2>
      </section>
    );
  }

  const data = await inVisitorZone(() => getPlanData(tenantId));
  const initialTab = PLAN_TABS.find((known) => known === tab) ?? "forecast";

  return <PlanView data={data} initialTab={initialTab} canSave={!isDemo} />;
}
