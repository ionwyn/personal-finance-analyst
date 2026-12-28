import type { Metadata } from "next";

import { CalculatorView } from "@/components/features/calculator/calculator-view";
import { getCalculatorData } from "@/lib/calculator/getCalculatorData";
import { getSessionTenant } from "@/lib/session";
import { inVisitorZone } from "@/lib/visitor-zone";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Calculator" };

export default async function CalculatorPage() {
  const { tenantId } = await getSessionTenant();

  if (!tenantId) {
    return (
      <section className="empty-state">
        <h2>Nothing here yet</h2>
      </section>
    );
  }

  return <CalculatorView data={await inVisitorZone(() => getCalculatorData(tenantId))} />;
}
