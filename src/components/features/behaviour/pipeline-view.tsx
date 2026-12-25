import { Panel } from "@/components/ui";
import { formatRelativeTime } from "@/lib/format";
import { USAGE_EVENT_INFO, USAGE_RETENTION_DAYS } from "@/lib/telemetry/contract/events";
import type { QueryResults } from "@/lib/telemetry/contract/queries";

import styles from "./behaviour.module.scss";
import { formatBytes, formatCount, formatPeople, formatSeconds } from "./format";
import { Lead, NothingYet, Table } from "./parts";

export type OutboxStatus = { waiting: number; stored: number; bytes: number };

const HOUR = new Intl.DateTimeFormat("en", {
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "UTC",
});

export function PipelineView({
  data,
  outbox,
}: {
  data: QueryResults["pipeline"];
  /** The app's own copy. Null for simulated data, which never passes through the app. */
  outbox: OutboxStatus | null;
}) {
  const stages: [string, string, string][] = [
    ...(outbox
      ? [
          [
            "Waiting in the app’s database",
            formatCount(outbox.waiting),
            "Not sent to the platform yet. Goes up while the platform is off.",
          ] as [string, string, string],
        ]
      : []),
    [
      "Waiting in the queue",
      formatCount(data.waiting),
      "Received, but not stored yet. Should drop to 0 within seconds.",
    ],
    [
      "Set aside",
      formatCount(data.deadLetters),
      "Messages nothing could read, from the last 7 days. Should be 0.",
    ],
    [
      "Stored",
      formatCount(data.events),
      `From ${formatPeople(data.people)}, in ${formatBytes(data.bytes)}. Deleted after ${USAGE_RETENTION_DAYS} days.`,
    ],
    ...(outbox
      ? [
          [
            "Kept in the app’s database",
            formatCount(outbox.stored),
            `Uses ${formatBytes(outbox.bytes)} there. The app needs its own copy for downloads.`,
          ] as [string, string, string],
        ]
      : []),
  ];

  return (
    <>
      <Panel
        title="Where events are"
        meta={`LAST ONE ARRIVED ${formatRelativeTime(data.lastReceivedAt ? new Date(data.lastReceivedAt) : null).toUpperCase()}`}
        flush
      >
        <Table
          head={
            <>
              <th>Place</th>
              <th className="num">Events</th>
              <th>What it means</th>
            </>
          }
        >
          {stages.map(([name, count, meaning]) => (
            <tr key={name}>
              <td>{name}</td>
              <td className="num">{count}</td>
              <td>{meaning}</td>
            </tr>
          ))}
        </Table>
        <p className={styles.foot}>
          {data.processing
            ? "Live processing is on: events are also worked on while they arrive."
            : "Live processing is off, so the Live page only shows what is stored."}
        </p>
      </Panel>

      <div className={styles.columns}>
        <Panel title="Arrivals by hour" meta="LAST 2 DAYS, UTC" flush>
          <Lead>
            The delay is from something happening to it arriving here. A long one means events
            waited somewhere, which is normal after the platform was off.
          </Lead>
          {data.hourly.length === 0 ? (
            <NothingYet>Nothing arrived in the last two days.</NothingYet>
          ) : (
            <Table
              head={
                <>
                  <th>Hour</th>
                  <th className="num">Events</th>
                  <th className="num">Usual delay</th>
                  <th className="num">Slowest 5%</th>
                </>
              }
            >
              {[...data.hourly].reverse().map((row) => (
                <tr key={row.hour}>
                  <td>{HOUR.format(new Date(row.hour))}</td>
                  <td className="num">{formatCount(row.events)}</td>
                  <td className="num">{formatSeconds(row.delayP50)}</td>
                  <td className="num">{formatSeconds(row.delayP95)}</td>
                </tr>
              ))}
            </Table>
          )}
        </Panel>

        <Panel title="Arrivals by kind" meta="LAST 2 DAYS" flush>
          {data.names.length === 0 ? (
            <NothingYet>Nothing arrived in the last two days.</NothingYet>
          ) : (
            <Table
              head={
                <>
                  <th>Event</th>
                  <th className="num">Events</th>
                </>
              }
            >
              {data.names.map((row) => (
                <tr key={row.name} title={USAGE_EVENT_INFO[row.name]}>
                  <td className={styles.mono}>{row.name}</td>
                  <td className="num">{formatCount(row.events)}</td>
                </tr>
              ))}
            </Table>
          )}
        </Panel>
      </div>
    </>
  );
}
