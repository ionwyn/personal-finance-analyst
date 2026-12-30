import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";

import { QuotaMeter } from "@/components/features/supply-chain/quota-meter";
import { SubNav } from "@/components/features/supply-chain/sc-subnav";
import styles from "@/components/features/supply-chain/splc.module.scss";
import { SkeletonLine } from "@/components/shared/skeleton";
import { getSessionTenant } from "@/lib/session";
import { getUsage } from "@/lib/valafi/governor";

export const dynamic = "force-dynamic";

async function Quota() {
  return <QuotaMeter initial={await getUsage()} />;
}

export default async function SupplyChainLayout({ children }: { children: ReactNode }) {
  // Lookups need someone signed in, so the demo leaves this part out.
  if ((await getSessionTenant()).isDemo) notFound();

  return (
    <div className={styles.shell}>
      <header className={styles.shellHead}>
        <div>
          <h1 className={styles.h1}>Supply Chain</h1>
          <p className={styles.sub}>
            SEC-filing supply graph · suppliers, customers, competitors &amp; concentration risk
          </p>
        </div>
        <Suspense fallback={<SkeletonLine width={220} height={36} />}>
          <Quota />
        </Suspense>
      </header>
      <SubNav />
      <div className={styles.body}>{children}</div>
    </div>
  );
}
