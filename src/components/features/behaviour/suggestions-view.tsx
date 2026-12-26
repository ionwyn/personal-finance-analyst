import type { ToolMethod } from "@prisma/client";
import type { Route } from "next";
import Link from "next/link";

import { Panel } from "@/components/ui";
import type { Filters } from "@/lib/behaviour/filters";
import type { Suggestion } from "@/lib/behaviour/suggestions";
import { formatRelativeTime } from "@/lib/format";
import {
  beatsPopular,
  CHANCE_BANDS,
  ENOUGH,
  LEAVING_INPUTS,
  LIKELY,
  PREDICT_DAYS,
} from "@/lib/telemetry/contract/predictions";
import type { QueryResults } from "@/lib/telemetry/contract/queries";
import { TOOLS } from "@/lib/telemetry/contract/tools";

import styles from "./behaviour.module.scss";
import { formatCount, formatPeople, formatShare, shareOf } from "./format";
import { Lead, Meter, NothingYet, Table } from "./parts";

const WEEKS = `${PREDICT_DAYS / 7} weeks`;

function FixNext({ suggestions, filters }: { suggestions: Suggestion[]; filters: Filters }) {
  const shared = { data: filters.dataset, days: String(filters.days) };
  return (
    <Panel title="Fix this next" meta="MOST PEOPLE FIRST" flush>
      <Lead>
        Everything the other dashboards say is worth acting on. The number is about how many people
        ran into it, or would gain from it, in this period.
      </Lead>
      {suggestions.length === 0 ? (
        <NothingYet>
          Nothing stands out. Either all is well, or there are too few people to tell.
        </NothingYet>
      ) : (
        <ol className={styles.steps}>
          {suggestions.map(({ key, title, why, people, path, query }) => (
            <li key={key} className={styles.suggestion}>
              <div>
                <div className={styles.stepName}>{title}</div>
                <p className={styles.note}>{why}</p>
              </div>
              <span className={styles.stepCount}>
                {people === null ? "" : `≈ ${formatPeople(people)}`}
              </span>
              <Link
                className={styles.evidence}
                href={
                  `/admin/behaviour${path}?${new URLSearchParams({ ...shared, ...query })}` as Route
                }
              >
                See the numbers
              </Link>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

function Leaving({ data }: { data: QueryResults["leaving"] }) {
  const { test, weights, now, bands } = data;
  const inputs = Object.values(LEAVING_INPUTS)
    .map((label, i) => ({ label, weight: weights?.[i] ?? 0 }))
    .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight));
  const strongest = Math.max(...inputs.map((input) => Math.abs(input.weight)));
  if (!weights || !test) {
    return (
      <Panel title="Who may stop coming" flush>
        <NothingYet>
          A model needs at least {ENOUGH.learn} examples to learn from and {ENOUGH.test} more people
          to be tested on. An example is one person in one week. There are{" "}
          {formatCount(Math.round(data.learnedFrom))} so far.
        </NothingYet>
      </Panel>
    );
  }

  const better = test.model > test.guess;
  return (
    <Panel title="Who may stop coming" meta={`NEXT ${WEEKS.toUpperCase()}`} flush>
      <Lead>
        <strong className={styles.verdict}>
          {formatCount(now.likely)} of the {formatPeople(now.people)} who came in the last {WEEKS}{" "}
          probably won&rsquo;t come back in the next {WEEKS}.
        </strong>{" "}
        This comes from what people did before they stopped coming in earlier weeks.
      </Lead>
      <Lead>
        To test it, it predicted the most recent {WEEKS} without having seen them. Given one person
        who left and one who stayed, it points to the right one {formatShare(test.model)} of the
        time. Going only by who came last, that would be {formatShare(test.guess)}, and tossing a
        coin 50%.{" "}
        {better ? "" : "The simple rule does at least as well here, so don’t rely on the model."}
      </Lead>
      <Table
        head={
          <>
            <th>Predicted chance of leaving</th>
            <th className="num">People</th>
            <th className="num">Expected to leave</th>
            <th className="num">Really left</th>
            <th aria-hidden="true" />
          </>
        }
      >
        {bands.map(({ band, people, expected, left }) => (
          <tr key={band}>
            <td>
              {CHANCE_BANDS[band] * 100}–{CHANCE_BANDS[band + 1] * 100}%
              {CHANCE_BANDS[band] >= LIKELY ? " (likely)" : ""}
            </td>
            <td className="num">{formatCount(people)}</td>
            <td className="num">{formatShare(expected)}</td>
            <td className="num">{formatShare(shareOf(left, people))}</td>
            <td className={styles.meterCell}>
              <Meter share={shareOf(left, people)} />
            </td>
          </tr>
        ))}
      </Table>
      <details className={styles.details}>
        <summary>What it goes by</summary>
        <Table
          head={
            <>
              <th>What it looks at</th>
              <th>The more of it</th>
              <th>How much it counts</th>
            </>
          }
        >
          {inputs.map(({ label, weight }) => (
            <tr key={label}>
              <td>{label}</td>
              <td>{weight > 0 ? "the likelier to leave" : "the likelier to stay"}</td>
              <td className={styles.meterCell}>
                <Meter share={strongest > 0 ? Math.abs(weight) / strongest : 0} />
              </td>
            </tr>
          ))}
        </Table>
        <p className={`${styles.note} ${styles.foot}`}>
          These go together with leaving. That doesn&rsquo;t mean they cause it, which only an
          experiment can show. Two that say nearly the same thing also share the credit.
        </p>
      </details>
    </Panel>
  );
}

const METHODS: Record<ToolMethod, string> = {
  MODEL: "Tips in the app go by this model",
  POPULARITY: "Tips in the app go by what most people start to use",
};

function NextTool({
  data,
  method,
  isLive,
}: {
  data: QueryResults["nextTool"];
  method: { method: ToolMethod; updatedAt: Date } | null;
  isLive: boolean;
}) {
  const { test, tools } = data;
  const inApp = !isLive
    ? null
    : method
      ? `${METHODS[method.method]}, last updated ${formatRelativeTime(method.updatedAt)}.`
      : "Until there is enough to go by, tips in the app follow a fixed order.";
  return (
    <Panel title="What to suggest to people" meta={`NEXT ${WEEKS.toUpperCase()}`} flush>
      <Lead>
        For everyone who hasn&rsquo;t opened a tool yet, a model works out which one they are most
        likely to start using, from the pages they do use.{" "}
        {test ? (
          <>
            In the most recent {WEEKS}, which it hadn&rsquo;t seen, its first choice was right for{" "}
            {formatCount(test.model)} of {formatPeople(test.people)}. Always suggesting the most
            popular tool was right for {formatCount(test.popular)}.{" "}
            {beatsPopular(test)
              ? "That’s more than luck, so the model is worth using."
              : "The difference could be luck, so popularity is good enough for now."}
          </>
        ) : (
          "There are too few people to test one yet."
        )}{" "}
        {inApp} Tips only appear while the experiment “A tip about something new” is running, or
        once it&rsquo;s on for everyone.
      </Lead>
      {tools.length === 0 ? null : (
        <Table
          head={
            <>
              <th>Tool</th>
              <th className="num">Haven&rsquo;t opened it</th>
              <th className="num">Usually open it within {WEEKS}</th>
              <th className="num">First choice for</th>
            </>
          }
        >
          {[...tools]
            .sort((a, b) => (b.first ?? 0) - (a.first ?? 0) || b.usually - a.usually)
            .map(({ id, people, usually, first }) => (
              <tr key={id}>
                <td>{TOOLS[id].name}</td>
                <td className="num">{formatCount(people)}</td>
                <td className="num">{formatShare(usually)}</td>
                <td className="num">{formatCount(first)}</td>
              </tr>
            ))}
        </Table>
      )}
    </Panel>
  );
}

export function SuggestionsView({
  suggestions,
  leaving,
  nextTool,
  method,
  filters,
}: {
  suggestions: Suggestion[];
  leaving: QueryResults["leaving"] | null;
  nextTool: QueryResults["nextTool"] | null;
  method: { method: ToolMethod; updatedAt: Date } | null;
  filters: Filters;
}) {
  return (
    <>
      <FixNext suggestions={suggestions} filters={filters} />
      {leaving ? <Leaving data={leaving} /> : null}
      {nextTool ? (
        <NextTool data={nextTool} method={method} isLive={filters.dataset === "live"} />
      ) : null}
    </>
  );
}
