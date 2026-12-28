import type { Metadata } from "next";

import { PlaidLinkButton } from "@/components/actions/plaid-link-button";
import { CycleView } from "@/components/features/cycles/cycle-view";
import { PageHeader } from "@/components/ui";
import { getCurrentCycleData } from "@/lib/cycles/getCurrentCycle";
import { getRecurringCandidates } from "@/lib/cycles/recurring-candidates";
import { getSessionTenant } from "@/lib/session";
import { inVisitorZone } from "@/lib/visitor-zone";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Pay Cycles" };

export default async function CyclesPage() {
  const { tenantId, isDemo } = await getSessionTenant();

  if (!tenantId) {
    return (
      <section className="empty-state">
        <h2>Nothing here yet</h2>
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
      <CycleView data={data} discoveryCandidates={discoveryCandidates} canEdit={!isDemo} />

      <div className="foot-note">
        <span>
          An estimate from your own balances and bills. A bill the app doesn&rsquo;t know about
          isn&rsquo;t taken off, so check the list above.
        </span>
      </div>
    </>
  );
}
