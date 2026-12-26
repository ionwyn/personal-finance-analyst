import type { ReactNode } from "react";

/** The card every sign-in page is drawn in. */
export function AuthPanel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="center-shell">
      <section className="signin-panel">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div className="brand-mark">WYN</div>
          <div className="brand-name">WYN Financial Ltd.</div>
        </div>
        <p className="eyebrow">Private workspace</p>
        <h1>{title}</h1>
        {children}
      </section>
    </main>
  );
}
