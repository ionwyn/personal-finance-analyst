import type { CSSProperties, ReactNode } from "react";

import type { WidgetId } from "@/lib/telemetry/contract/registry";

export function Panel({
  title,
  meta,
  actions,
  flush = false,
  bodyStyle,
  widget,
  children,
}: {
  title: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  flush?: boolean;
  bodyStyle?: CSSProperties;
  /** Name for usage tracking, for panels worth knowing were seen. */
  widget?: WidgetId;
  children: ReactNode;
}) {
  return (
    <div className="panel" data-widget={widget}>
      <div className="panel-head">
        <div className="panel-title">{title}</div>
        {actions ?? (meta ? <div className="panel-meta">{meta}</div> : null)}
      </div>
      <div className={`panel-body${flush ? " flush" : ""}`} style={bodyStyle}>
        {children}
      </div>
    </div>
  );
}
