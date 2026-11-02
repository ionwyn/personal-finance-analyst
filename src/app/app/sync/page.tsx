import { SyncHealthView } from "@/components/features/sync/sync-health-view";
import { getSessionTenant } from "@/lib/session";
import { getSyncHealth } from "@/lib/sync/health";

export const dynamic = "force-dynamic";

export default async function SyncHealthPage() {
  const { tenantId, isDemo } = await getSessionTenant();

  if (!tenantId) {
    return (
      <section className="empty-state">
        <h2>No tenant found</h2>
      </section>
    );
  }

  const health = await getSyncHealth(tenantId);

  return <SyncHealthView health={health} isDemo={isDemo} />;
}
