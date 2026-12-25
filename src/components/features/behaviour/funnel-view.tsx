import { Panel } from "@/components/ui";
import { stepLabel } from "@/lib/behaviour/funnels";
import type { QueryResults } from "@/lib/telemetry/contract/queries";

import styles from "./behaviour.module.scss";
import { formatCount, formatShare, shareOf } from "./format";
import { Lead, Meter, NothingYet, Table } from "./parts";

const DEVICE_LABEL = { phone: "Phone", tablet: "Tablet", desktop: "Computer" };

export function FunnelView({ codes, data }: { codes: string[]; data: QueryResults["funnel"] }) {
  const { steps, devices } = data;
  // The share that gives up before each step. The largest is where to look first.
  const lost = steps.map((count, i) => {
    const kept = i === 0 ? null : shareOf(count, steps[i - 1]);
    return kept === null ? null : 1 - kept;
  });
  const worst = Math.max(...lost.map((share) => share ?? 0));

  if (steps[0] === 0) {
    return (
      <Panel title="Funnel" flush>
        <NothingYet>Nobody took the first step in this period.</NothingYet>
      </Panel>
    );
  }
  return (
    <>
      <Panel
        title="Funnel"
        meta={`${formatShare(shareOf(steps[steps.length - 1], steps[0]))} GET TO THE END`}
        flush
      >
        <ol className={styles.steps}>
          {steps.map((count, i) => (
            // The same step may be in a funnel twice.
            <li key={i}>
              {i > 0 ? (
                <div className={`${styles.drop} ${lost[i] === worst ? styles.dropWorst : ""}`}>
                  {lost[i] === null
                    ? "Too few people to say how many stop here"
                    : `${formatShare(lost[i])} stop here${lost[i] === worst && worst > 0 ? ", the most of any step" : ""}`}
                </div>
              ) : null}
              <div className={styles.step}>
                <span className={styles.stepName}>
                  {i + 1}. {stepLabel(codes[i])}
                </span>
                <Meter share={shareOf(count, steps[0])} />
                <span className={styles.stepCount}>
                  {formatCount(count)} · {formatShare(shareOf(count, steps[0]))}
                </span>
              </div>
            </li>
          ))}
        </ol>
        <div className={styles.foot}>
          <p className={styles.note}>
            Counts people, not visits. All steps have to happen in this order, within a day of the
            first.
          </p>
        </div>
      </Panel>

      <Panel title="By device" flush>
        {devices.length === 0 ? (
          <Lead>Too few people on each device to compare them.</Lead>
        ) : (
          <Table
            head={
              <>
                <th>Device</th>
                {steps.map((_, i) => (
                  <th key={i} className="num">
                    Step {i + 1}
                  </th>
                ))}
                <th className="num">To the end</th>
              </>
            }
          >
            {devices.map((row) => (
              <tr key={row.device}>
                <td>{DEVICE_LABEL[row.device]}</td>
                {row.steps.map((count, i) => (
                  <td key={i} className="num">
                    {formatCount(count)}
                  </td>
                ))}
                <td className="num">
                  {formatShare(shareOf(row.steps[row.steps.length - 1], row.steps[0]))}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
    </>
  );
}
