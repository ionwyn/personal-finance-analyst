import { Panel } from "@/components/ui";
import type { QueryResults } from "@/lib/telemetry/contract/queries";

import styles from "./behaviour.module.scss";
import { formatCount, formatShare, shareOf } from "./format";
import { Meter, NothingYet, Table } from "./parts";

function Side({
  title,
  edge,
  rows,
}: {
  title: string;
  /** What an empty path means here. */
  edge: string;
  rows: QueryResults["journeys"]["before"];
}) {
  const total = rows.reduce((sum, row) => sum + row.visits, 0);
  return (
    <Panel title={title} flush>
      {rows.length === 0 ? (
        <NothingYet />
      ) : (
        <Table
          head={
            <>
              <th>Page</th>
              <th className="num">Times</th>
              <th className="num">Share</th>
              <th aria-hidden="true" />
            </>
          }
        >
          {rows.slice(0, 12).map((row) => (
            <tr key={row.path}>
              <td>
                {row.path ? <span className={styles.mono}>{row.path}</span> : <em>{edge}</em>}
              </td>
              <td className="num">{formatCount(row.visits)}</td>
              <td className="num">{formatShare(shareOf(row.visits, total))}</td>
              <td className={styles.meterCell}>
                <Meter share={shareOf(row.visits, total)} />
              </td>
            </tr>
          ))}
        </Table>
      )}
    </Panel>
  );
}

export function JourneysView({ data }: { data: QueryResults["journeys"] }) {
  return (
    <div className={styles.columns}>
      <Side title="The page before" edge="Started their visit here" rows={data.before} />
      <Side title="The page after" edge="Ended their visit here" rows={data.after} />
    </div>
  );
}
