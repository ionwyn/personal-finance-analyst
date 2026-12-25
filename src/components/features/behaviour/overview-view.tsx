import type { ReactNode } from "react";

import { Panel } from "@/components/ui";
import type { QueryResults } from "@/lib/telemetry/contract/queries";

import styles from "./behaviour.module.scss";
import { DailyPeopleChart } from "./daily-chart";
import { formatCount, formatSeconds, formatShare, shareOf } from "./format";
import { Change, NothingYet, ShareCells, Table } from "./parts";

const DEVICE_LABEL = { phone: "Phone", tablet: "Tablet", desktop: "Computer" };

function Figure({ label, value, meta }: { label: string; value: string; meta: ReactNode }) {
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

export function OverviewView({ data }: { data: QueryResults["overview"] }) {
  const { current, previous, daily, devices } = data;
  if (current.people === 0) {
    return (
      <Panel title="People" flush>
        <NothingYet />
      </Panel>
    );
  }
  const returning = shareOf(current.returning, current.people);

  return (
    <>
      <div className="kpi-grid">
        <Figure
          label="People"
          value={formatCount(current.people)}
          meta={
            <>
              <Change now={current.people} before={previous.people} /> on the period before
            </>
          }
        />
        <Figure
          label="Visits"
          value={formatCount(current.sessions)}
          meta={
            <>
              <Change now={current.sessions} before={previous.sessions} /> on the period before
            </>
          }
        />
        <Figure
          label="Been here before"
          value={formatShare(returning)}
          meta="of people, seen before this period"
        />
        <Figure
          label="Active time"
          value={formatSeconds(current.secondsPerSession)}
          meta="in a typical visit"
        />
      </div>

      <Panel title="People each day" meta="UTC DAYS · THE CIRCLE IS TODAY SO FAR" flush>
        <DailyChart days={daily} />
      </Panel>

      <Panel title="Devices" meta="SOME PEOPLE USE SEVERAL" flush>
        <Table
          head={
            <>
              <th>Device</th>
              <th className="num">People</th>
              <th className="num">Share</th>
              <th aria-hidden="true" />
              <th className="num">Visits</th>
            </>
          }
        >
          {devices.map((row) => (
            <tr key={row.device}>
              <td>{DEVICE_LABEL[row.device]}</td>
              <ShareCells part={row.people} total={current.people} />
              <td className="num">{formatCount(row.sessions)}</td>
            </tr>
          ))}
        </Table>
      </Panel>
    </>
  );
}

function DailyChart({ days }: { days: QueryResults["overview"]["daily"] }) {
  return (
    <>
      <div className={styles.chart}>
        <DailyPeopleChart days={days} />
      </div>
      <details className={styles.details}>
        <summary>Show as a table</summary>
        <Table
          head={
            <>
              <th>Day</th>
              <th className="num">People</th>
              <th className="num">Visits</th>
            </>
          }
        >
          {days.map((day) => (
            <tr key={day.day}>
              <td>{day.day}</td>
              <td className="num">{formatCount(day.people)}</td>
              <td className="num">{formatCount(day.sessions)}</td>
            </tr>
          ))}
        </Table>
      </details>
    </>
  );
}
