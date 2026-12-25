import { Panel } from "@/components/ui";
import type { People, QueryResults } from "@/lib/telemetry/contract/queries";

import styles from "./behaviour.module.scss";
import { formatCount, formatShare, shareOf } from "./format";
import { Lead, NothingYet } from "./parts";

type Cohort = QueryResults["retention"]["cohorts"][number];

const weekLabel = (day: string) =>
  new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" }).format(
    new Date(`${day}T00:00:00Z`)
  );

/** All cohorts together, for each week since joining. */
export function averageRetention(cohorts: Cohort[]): (number | null)[] {
  const weeks = Math.max(0, ...cohorts.map((cohort) => cohort.weeks.length));
  return Array.from({ length: weeks }, (_, week) => {
    const counted = cohorts.flatMap((cohort) =>
      cohort.weeks.filter((item) => item.week === week && item.returned !== null)
    );
    const eligible = counted.reduce((sum, item) => sum + item.eligible, 0);
    return shareOf(
      counted.reduce((sum, item) => sum + (item.returned ?? 0), 0),
      eligible
    );
  });
}

function Cell({ share, title }: { share: number | null; title?: string }) {
  // One hue, stronger for more. Kept pale enough to read the number on it.
  const strength = Math.round((share ?? 0) * 55);
  return (
    <td
      title={title}
      style={{ background: `color-mix(in srgb, var(--info) ${strength}%, var(--surface-2))` }}
    >
      {formatShare(share)}
    </td>
  );
}

export function RetentionView({ data }: { data: QueryResults["retention"] }) {
  const cohorts = data.cohorts.filter((cohort) => cohort.weeks.length > 0);
  const average = averageRetention(cohorts);

  return (
    <Panel title="Do people come back?" flush>
      <Lead>
        Each row is everyone first seen in that week. Week 1 is the share who used the app again in
        their second seven days, and so on. When the numbers level off, those people have made it a
        habit. When they keep falling to zero, nobody has.
      </Lead>
      {average.length === 0 ? (
        <NothingYet>
          Nobody has been here for a full week yet. Choose a longer period or come back later.
        </NothingYet>
      ) : (
        <div className={`${styles.scroll} ${styles.lead}`}>
          <table className={styles.cohorts}>
            <thead>
              <tr>
                <th scope="col">First seen</th>
                <th scope="col">People</th>
                {average.map((_, week) => (
                  <th key={week} scope="col">
                    Week {week}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Everyone</th>
                <th>{formatCount(total(cohorts.map((cohort) => cohort.people)))}</th>
                {average.map((share, week) => (
                  <Cell key={week} share={share} />
                ))}
              </tr>
              {cohorts.map((cohort) => (
                <tr key={cohort.week}>
                  <th scope="row">Week of {weekLabel(cohort.week)}</th>
                  <th>{formatCount(cohort.people)}</th>
                  {cohort.weeks.map((week) => (
                    <Cell
                      key={week.week}
                      share={shareOf(week.returned, week.eligible)}
                      title={`${formatCount(week.returned)} of ${formatCount(week.eligible)}`}
                    />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className={styles.foot}>
        <p className={styles.note}>
          Someone counts towards a week only once it’s over for them, so the latest rows are short.
        </p>
      </div>
    </Panel>
  );
}

const total = (counts: People[]) => counts.reduce<number>((sum, count) => sum + (count ?? 0), 0);
