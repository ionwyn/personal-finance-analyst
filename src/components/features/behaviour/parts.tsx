import type { ReactNode } from "react";

import { Panel } from "@/components/ui";
import type { PlatformOff } from "@/lib/behaviour/ask";
import { formatRelativeTime } from "@/lib/format";
import type { People } from "@/lib/telemetry/contract/queries";

import styles from "./behaviour.module.scss";
import { formatCount, formatShare, shareOf } from "./format";

/** What a dashboard shows when there is nobody to ask. */
export function PlatformOffPanel({ off }: { off: PlatformOff }) {
  return (
    <Panel title={off.configured ? "The event platform isn’t answering" : "Not connected yet"}>
      <p className={styles.note}>
        {off.configured
          ? "It may be switched off. These dashboards come back by themselves once it’s on. To start it on your own computer, run npm run telemetry:up. If it’s already running, its gateway’s log says what went wrong."
          : "These dashboards need the event platform. Its README, in services/telemetry, explains how to start it and which two settings the app needs."}
      </p>
      <p className={styles.note}>
        {off.lastSentAt
          ? `It last received events ${formatRelativeTime(off.lastSentAt)}. `
          : "It hasn’t received any events from here yet. "}
        {off.waiting === 0
          ? "Nothing is waiting to be sent."
          : `${formatCount(off.waiting)} ${off.waiting === 1 ? "event is" : "events are"} waiting, and will be sent when it’s back.`}
      </p>
    </Panel>
  );
}

export function NothingYet({ children }: { children?: ReactNode }) {
  return (
    <div className={styles.lead}>
      <p className={styles.note}>
        {children ?? "Nothing recorded in this period. Only people who turned tracking on count."}
      </p>
    </div>
  );
}

export function Lead({ children }: { children: ReactNode }) {
  return (
    <div className={styles.lead}>
      <p className={styles.note}>{children}</p>
    </div>
  );
}

export function Figure({ label, value, meta }: { label: string; value: string; meta: ReactNode }) {
  return (
    <div className="kpi">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      <div className="kpi-meta">
        <span>{meta}</span>
      </div>
    </div>
  );
}

/** A bar as long as the share. Decorative: the number is always beside it. */
export function Meter({ share }: { share: number | null }) {
  return (
    <span className={styles.meter} aria-hidden="true">
      <i style={{ width: `${Math.min(100, Math.max(0, (share ?? 0) * 100))}%` }} />
    </span>
  );
}

export function ShareCells({ part, total }: { part: People; total: People }) {
  const share = shareOf(part, total);
  return (
    <>
      <td className="num">{formatCount(part)}</td>
      <td className="num">{formatShare(share)}</td>
      <td className={styles.meterCell}>
        <Meter share={share} />
      </td>
    </>
  );
}

/** Change since the period before. Up isn't always good, so it has no colour. */
export function Change({ now, before }: { now: People; before: People }) {
  if (now === null || before === null || before === 0) {
    return <span className={styles.quiet}>{now === 0 ? "–" : before === 0 ? "new" : "–"}</span>;
  }
  const change = Math.round((now / before - 1) * 100);
  return <span>{change > 0 ? `+${change}%` : `${change}%`}</span>;
}

export function Table({ head, children }: { head: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.scroll}>
      <table className="table">
        <thead>
          <tr>{head}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
