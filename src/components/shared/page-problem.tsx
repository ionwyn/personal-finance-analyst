import type { ReactNode } from "react";

/** Shown in place of a page that's missing or broken. */
export function PageProblem({
  title,
  children,
  actions,
}: {
  title: string;
  children: ReactNode;
  actions: ReactNode;
}) {
  return (
    <section className="empty-state page-problem">
      <h1>{title}</h1>
      {children}
      <div className="page-problem-actions">{actions}</div>
    </section>
  );
}
