import { TriangleAlert } from "lucide-react";

import { Panel } from "@/components/ui";
import { formatRelativeTime } from "@/lib/format";
import type { Alert, QueryResults } from "@/lib/telemetry/contract/queries";

import styles from "./behaviour.module.scss";
import { formatCount, formatPeople, formatSeconds } from "./format";
import { LiveRefresh } from "./live-refresh";
import { MinuteChart } from "./minute-chart";
import { Figure, Lead, NothingYet, ShareCells, Table } from "./parts";

const MINUTE = 60_000;
const TROUBLE: Record<Alert["kind"], string> = {
  error: "Errors",
  rage_click: "Repeated clicks",
  dead_click: "Clicks on nothing",
};

function AlertRow({ alert, now }: { alert: Alert; now: number }) {
  // A minute is judged half a minute after it ends, so the newest is always a bit old.
  const isGoingOn = now - alert.to < 3 * MINUTE;
  const lasted = (alert.to - alert.from) / 1000 + 60;
  return (
    <tr>
      <td>
        {isGoingOn ? (
          <span className={styles.flag}>
            <TriangleAlert size={12} aria-hidden="true" />
            Now
          </span>
        ) : (
          <span className={styles.quiet}>Over</span>
        )}
      </td>
      <td>{TROUBLE[alert.kind]}</td>
      <td className={styles.mono}>{alert.path}</td>
      <td>{formatRelativeTime(new Date(alert.from))}</td>
      <td className="num">{formatSeconds(lasted)}</td>
      <td className="num">{formatCount(alert.times)}</td>
      <td className="num">{alert.usual < 0.95 ? "Under 1" : Math.round(alert.usual)}</td>
      <td className="num">{formatCount(alert.people)}</td>
    </tr>
  );
}

export function LiveView({ data, now }: { data: QueryResults["live"]; now: number }) {
  const { processing, people, pages, lastHour, minutes, alerts, visits } = data;
  return (
    <>
      <LiveRefresh seconds={10} />
      {processing ? null : (
        <Panel title="Live processing is off">
          <p className={styles.note}>
            Events still arrive and are stored, but nobody works on them right away. To see who is
            here, what suddenly goes wrong and whole visits, run npm run telemetry:up -- --live on
            the computer the event platform runs on. It needs about 1.5 GB of extra memory.
          </p>
        </Panel>
      )}

      <div className="kpi-grid">
        <Figure
          label="Here now"
          value={processing || people !== 0 ? formatCount(people) : "–"}
          meta="people in the last 5 minutes"
        />
        <Figure label="Last hour" value={formatCount(lastHour)} meta="people" />
        <Figure
          label="Visits"
          value={visits.people === null ? formatCount(null) : formatCount(visits.finished)}
          meta="finished in the last day"
        />
        <Figure
          label="A typical visit"
          value={visits.finished === 0 ? "–" : formatSeconds(visits.seconds)}
          meta={
            visits.finished === 0
              ? "of active use"
              : `of active use, over ${visits.pages} ${visits.pages === 1 ? "page" : "pages"}`
          }
        />
      </div>

      <Panel title="Suddenly worse" meta="LAST DAY" flush>
        <Lead>
          Pages where something went wrong at least 5 times in 10 minutes, and more than three times
          as often as in the hour before.
        </Lead>
        {alerts.length === 0 ? (
          <NothingYet>Nothing in the last day.</NothingYet>
        ) : (
          <Table
            head={
              <>
                <th>State</th>
                <th>What</th>
                <th>Page</th>
                <th>Noticed</th>
                <th className="num">Lasted</th>
                <th className="num">In the worst 10 min</th>
                <th className="num">Usually</th>
                <th className="num">People</th>
              </>
            }
          >
            {alerts.map((alert) => (
              <AlertRow key={`${alert.kind}${alert.path}${alert.from}`} alert={alert} now={now} />
            ))}
          </Table>
        )}
      </Panel>

      <Panel title="Events each minute" meta="LAST HOUR" flush>
        {minutes.every((minute) => minute.events === 0) ? (
          <NothingYet>
            {lastHour === null ? "Too few people to show." : "Nothing in the last hour."}
          </NothingYet>
        ) : (
          <div className={styles.chart}>
            <MinuteChart minutes={minutes} />
          </div>
        )}
      </Panel>

      <div className={styles.columns}>
        <Panel title="Where people are" meta="LAST 5 MINUTES" flush>
          {pages.length === 0 ? (
            <NothingYet>
              {people === null ? "Too few people to show." : "Nobody is here."}
            </NothingYet>
          ) : (
            <Table
              head={
                <>
                  <th>Page</th>
                  <th className="num">People</th>
                  <th className="num">Share</th>
                  <th aria-hidden="true" />
                </>
              }
            >
              {pages.map((page) => (
                <tr key={page.path}>
                  <td className={styles.mono}>{page.path}</td>
                  <ShareCells part={page.people} total={people} />
                </tr>
              ))}
            </Table>
          )}
        </Panel>

        <Panel title="Whole visits" meta="LAST DAY" flush>
          <Lead>
            A visit is everything one person does with less than 30 quiet minutes in between, in
            whichever tabs. The other pages count each tab on its own.
          </Lead>
          <Lead>
            {visits.finished === 0
              ? "No visit has finished yet, or there are too few people to show. One counts as finished after 30 quiet minutes and 15 more in case something arrives late, the next time anyone does something."
              : `${formatCount(visits.finished)} visits by ${formatPeople(visits.people)} finished. ${formatCount(visits.severalTabs)} of them used more than one tab.`}
          </Lead>
        </Panel>
      </div>
    </>
  );
}
