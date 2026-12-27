import type { ReactNode } from "react";

/** A section that works, but has nothing for this particular security. */
export function NoData({ title, children }: { title?: string; children: ReactNode }) {
  const note = <p className="pos-no-data">{children}</p>;
  if (!title) return note;
  return (
    <div className="panel">
      <div className="panel-head">
        <div className="panel-title">{title}</div>
      </div>
      <div className="panel-body flush">{note}</div>
    </div>
  );
}
