import { Panel } from "@/components/ui";
import { ALL_FEATURES, featureLabel, widgetLabel } from "@/lib/behaviour/labels";
import type { QueryResults } from "@/lib/telemetry/contract/queries";

import { formatCount, formatShare, shareOf } from "./format";
import { Change, Lead, NothingYet, ShareCells, Table } from "./parts";

export function FeaturesView({ data }: { data: QueryResults["features"] }) {
  const used = data.items.filter((item) => item.kind === "feature" && item.people !== 0);
  const seen = data.items.filter((item) => item.kind === "widget" && item.people !== 0);
  const known = new Set(data.items.filter((item) => item.people !== 0).map((item) => item.id));
  const unused = Object.keys(ALL_FEATURES).filter((id) => !known.has(id));

  return (
    <>
      <Panel title="What people use" flush>
        <Lead>
          “Came back” is how many of them used it again on another day. A feature that many try and
          few come back to is worth a closer look.
        </Lead>
        {used.length === 0 ? (
          <NothingYet />
        ) : (
          <Table
            head={
              <>
                <th>Feature</th>
                <th className="num">People</th>
                <th className="num">Share</th>
                <th aria-hidden="true" />
                <th className="num">Change</th>
                <th className="num">Came back</th>
                <th className="num">Uses</th>
              </>
            }
          >
            {used.map((item) => (
              <tr key={item.id}>
                <td>{featureLabel(item.id)}</td>
                <ShareCells part={item.people} total={data.people} />
                <td className="num">
                  <Change now={item.people} before={item.previousPeople} />
                </td>
                <td className="num">{formatShare(shareOf(item.repeat, item.people))}</td>
                <td className="num">{formatCount(item.uses)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      <Panel title="Panels that were on screen" flush>
        {seen.length === 0 ? (
          <NothingYet />
        ) : (
          <Table
            head={
              <>
                <th>Panel</th>
                <th className="num">People</th>
                <th className="num">Share</th>
                <th aria-hidden="true" />
                <th className="num">Change</th>
              </>
            }
          >
            {seen.map((item) => (
              <tr key={item.id}>
                <td>{widgetLabel(item.id)}</td>
                <ShareCells part={item.people} total={data.people} />
                <td className="num">
                  <Change now={item.people} before={item.previousPeople} />
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      {unused.length > 0 && data.people !== 0 ? (
        <Panel title="Nobody used these" meta={`${unused.length} FEATURES`} flush>
          <Lead>{unused.map(featureLabel).join(" · ")}</Lead>
        </Panel>
      ) : null}
    </>
  );
}
