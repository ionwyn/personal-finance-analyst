import type { Metadata } from "next";
import { type ReactNode, Suspense } from "react";

import styles from "@/components/features/behaviour/behaviour.module.scss";
import { BehaviourNav } from "@/components/features/behaviour/behaviour-nav";
import { PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Behaviour" };

export default function BehaviourLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <PageHeader title="Behaviour" subtitle="How the app is used, by people who agreed to it" />
      <Suspense>
        <BehaviourNav />
      </Suspense>
      <div className={styles.stack}>{children}</div>
    </>
  );
}
