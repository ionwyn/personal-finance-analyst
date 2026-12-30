import type { ReactNode } from "react";

import { PlaidLinkButton } from "@/components/actions/plaid-link-button";
import { SnapTradeLinkButton } from "@/components/actions/snaptrade-actions";
import { PageHeader } from "@/components/ui";

/** In place of a page that has nothing to add up yet. */
export function LinkBankFirst({
  page,
  heading,
  children,
  canLink,
}: {
  page: string;
  heading: string;
  children: ReactNode;
  canLink: boolean;
}) {
  return (
    <>
      <PageHeader title={page} />
      <section className="empty-state">
        <h2>{heading}</h2>
        <p>{children}</p>
        {canLink ? <PlaidLinkButton /> : null}
      </section>
    </>
  );
}

export function LinkBrokerageFirst({ page, canLink }: { page: string; canLink: boolean }) {
  return (
    <>
      <PageHeader title={page} />
      <section className="empty-state">
        <h2>{canLink ? "Link your brokerage" : "No investments to show"}</h2>
        <p>
          {canLink
            ? "Then this page shows what you own, what it's worth and how it's doing. The app can only read your accounts. It never places trades."
            : "Only the app's owner can link a brokerage. Your bank accounts work as usual."}
        </p>
        {canLink ? <SnapTradeLinkButton /> : null}
      </section>
    </>
  );
}
