import type { Metadata } from "next";

import { RecapView } from "@/components/features/recap/recap-view";
import { LinkBankFirst } from "@/components/shared/link-first";
import { hasBankAccount } from "@/lib/linked";
import { getRecapData } from "@/lib/recap/getRecapData";
import { getSessionTenant } from "@/lib/session";
import { inVisitorZone } from "@/lib/visitor-zone";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Monthly Recap" };

export default async function RecapPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const [{ tenantId, isDemo }, { month }] = await Promise.all([getSessionTenant(), searchParams]);

  if (!tenantId || !(await hasBankAccount(tenantId))) {
    return (
      <LinkBankFirst
        page="Monthly Recap"
        heading="Link the accounts you spend from"
        canLink={!isDemo}
      >
        Then this page sums up each month: how it compares, your no-spend days and what changed.
      </LinkBankFirst>
    );
  }
  return <RecapView data={await inVisitorZone(() => getRecapData(tenantId, month))} />;
}
