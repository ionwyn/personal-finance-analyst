import { TriangleAlert } from "lucide-react";

import { Panel } from "@/components/ui";
import { hasProblem, problemsOn, SLOW_MS } from "@/lib/behaviour/friction";
import { formLabel } from "@/lib/behaviour/labels";
import type { QueryResults } from "@/lib/telemetry/contract/queries";

import styles from "./behaviour.module.scss";
import { formatCount, formatSeconds, formatShare, shareOf } from "./format";
import { Lead, NothingYet, ShareCells, Table } from "./parts";

function Reading({ value, flagged }: { value: string; flagged: boolean }) {
  if (!flagged) return value;
  return (
    <span className={styles.flag}>
      <TriangleAlert size={12} aria-label="Stands out" />
      {value}
    </span>
  );
}

export function FrictionView({ data }: { data: QueryResults["friction"] }) {
  // Pages with a problem first, then the busiest.
  const pages = [...data.pages].sort(
    (a, b) =>
      Number(hasProblem(b, data.pages)) - Number(hasProblem(a, data.pages)) || b.views - a.views
  );
  return (
    <>
      <Panel title="Pages that annoy people" flush>
        <Lead>
          How often something goes wrong for every 100 times a page is opened. The triangle marks a
          page that is at least three times worse than the rest of the app, or takes longer than{" "}
          {formatSeconds(SLOW_MS / 1000)} to show its main content for a quarter of visits.
        </Lead>
        {pages.length === 0 ? (
          <NothingYet />
        ) : (
          <Table
            head={
              <>
                <th>Page</th>
                <th className="num">Opened</th>
                <th className="num">Repeated clicks</th>
                <th className="num">Clicks on nothing</th>
                <th className="num">Errors</th>
                <th className="num">Main content after</th>
              </>
            }
          >
            {pages.map((page) => {
              const problems = problemsOn(page, data.pages);
              return (
                <tr key={page.path}>
                  <td className={styles.mono}>{page.path}</td>
                  <td className="num">{formatCount(page.views)}</td>
                  {(["rageClicks", "deadClicks", "errors"] as const).map((trouble) => (
                    <td key={trouble} className="num">
                      <Reading
                        value={((page[trouble] / page.views) * 100).toFixed(1)}
                        flagged={problems[trouble]}
                      />
                    </td>
                  ))}
                  <td className="num">
                    {page.lcp === null ? (
                      <span className={styles.quiet}>–</span>
                    ) : (
                      <Reading
                        value={`${(page.lcp / 1000).toFixed(1)} s`}
                        flagged={problems.slow}
                      />
                    )}
                  </td>
                </tr>
              );
            })}
          </Table>
        )}
      </Panel>

      <Panel title="Forms people leave" flush>
        {data.forms.length === 0 ? (
          <NothingYet />
        ) : (
          <Table
            head={
              <>
                <th>Form</th>
                <th className="num">Started</th>
                <th className="num">Saved</th>
                <th className="num">Share</th>
                <th aria-hidden="true" />
                <th className="num">Left</th>
              </>
            }
          >
            {data.forms.map((form) => (
              <tr key={form.form}>
                <td>{formLabel(form.form)}</td>
                <td className="num">{formatCount(form.started)}</td>
                <ShareCells part={form.submitted} total={form.started} />
                <td className="num">
                  {formatShare(shareOf(Math.max(0, form.started - form.submitted), form.started))}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
    </>
  );
}
