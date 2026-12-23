import type { Metadata } from "next";

import { RecapView } from "@/components/features/recap/recap-view";
import { getRecapData } from "@/lib/recap/getRecapData";
import { getSessionTenant } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Monthly Recap" };

export default async function RecapPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const [{ tenantId }, { month }] = await Promise.all([getSessionTenant(), searchParams]);

  if (!tenantId) {
    return (
      <section className="empty-state">
        <h2>No tenant found</h2>
      </section>
    );
  }
  return <RecapView data={await getRecapData(tenantId, month)} />;
}
