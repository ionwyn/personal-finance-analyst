import Link from "next/link";
import type { ReactNode } from "react";

import { Logo } from "@/components/shared/logo";
import { SessionAppShell } from "@/components/layout/session-app-shell";
import { getDeploymentMode } from "@/lib/env";
import { getSessionTenant } from "@/lib/session";
import styles from "@/components/features/docs/docs.module.scss";

export const dynamic = "force-dynamic";

export const metadata = { title: { template: "%s · Docs", default: "Docs" } };

/**
 * The guide is public. Signed-in users and demo visitors read it inside the app,
 * with the usual menu; anyone else gets a plain page, without private data.
 */
export default async function DocsLayout({ children }: { children: ReactNode }) {
  const { session, isDemo } = await getSessionTenant();

  if (getDeploymentMode() === "private" && !session?.user) {
    return (
      <div className={styles.publicPage}>
        <header className={styles.publicHeader}>
          <Link href="/docs">
            <Logo size={26} />
            WYN Financial · Docs
          </Link>
          <Link href="/signin">Sign in</Link>
        </header>
        <main>{children}</main>
      </div>
    );
  }

  return (
    <SessionAppShell session={session} isDemo={isDemo}>
      {children}
    </SessionAppShell>
  );
}
