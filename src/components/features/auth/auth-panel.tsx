import type { ReactNode } from "react";

import { Logo } from "@/components/shared/logo";

/** The card every sign-in page is drawn in. */
export function AuthPanel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="center-shell">
      <section className="signin-panel">
        <div className="signin-brand">
          <Logo size={32} />
          WYN Financial
        </div>
        <p className="eyebrow">Private workspace</p>
        <h1>{title}</h1>
        {children}
      </section>
    </main>
  );
}
