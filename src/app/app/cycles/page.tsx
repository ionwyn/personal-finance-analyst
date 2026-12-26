import { PlaidLinkButton } from "@/components/actions/plaid-link-button";
import { CycleView } from "@/components/features/cycles/cycle-view";
import { PageHeader } from "@/components/ui";
import { getCurrentCycleData } from "@/lib/cycles/getCurrentCycle";
import { getRecurringCandidates } from "@/lib/cycles/recurring-candidates";
import { getSessionTenant } from "@/lib/session";
import { inVisitorZone } from "@/lib/visitor-zone";

export const dynamic = "force-dynamic";

export default async function CyclesPage() {
  const { tenantId, isDemo } = await getSessionTenant();

  if (!tenantId) {
    return (
      <section className="empty-state">
        <h2>No tenant found</h2>
      </section>
    );
  }

  const [data, discoveryCandidates] = await Promise.all([
    inVisitorZone(() => getCurrentCycleData(tenantId)),
    getRecurringCandidates(tenantId),
  ]);

  if (!data?.hasBankAccount) {
    return (
      <>
        <PageHeader title="Current cycle" />
        <section className="empty-state">
          <h2>Link the account you&rsquo;re paid into</h2>
          <p>
            Then this page shows what you can safely move to savings before your next payday, after
            bills and card debt.
          </p>
          {!isDemo ? <PlaidLinkButton /> : null}
        </section>
      </>
    );
  }

  return (
    <>
      <CycleView data={data} discoveryCandidates={discoveryCandidates} />

      <div className="foot-note">
        <span>
          Safe-to-sweep is computed in real time. Pending charges, recurring accruals, and credit
          card balance (when due this cycle) are reserved conservatively.
        </span>
        <span>⌘1 dashboard · settings ⚙</span>
      </div>
    </>
  );
}
