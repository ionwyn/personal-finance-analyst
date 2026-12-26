import { Panel } from "@/components/ui";
import type { ExperimentState } from "@/lib/experiments/experiments";
import type { Difference } from "@/lib/experiments/stats";
import { judge, type Verdict, weeksLeft } from "@/lib/experiments/verdict";
import { formatRelativeTime } from "@/lib/format";
import { DAY_MS } from "@/lib/telemetry/contract/events";
import {
  type ExperimentId,
  experimentInfo,
  JUDGED_AFTER_DAYS,
  SLOW_LOAD_MS,
} from "@/lib/telemetry/contract/experiments";
import type { QueryResults } from "@/lib/telemetry/contract/queries";

import styles from "./behaviour.module.scss";
import { ExperimentControls } from "./experiment-controls";
import { formatCount, formatSeconds, formatShare, shareOf } from "./format";
import { Lead, Table } from "./parts";

export type ExperimentResult = {
  id: ExperimentId;
  /** Null for simulated people, whose experiments nobody starts. */
  state: ExperimentState | null;
  /** Null when it has never run, or the platform is off. */
  data: QueryResults["experiment"] | null;
};

const points = (value: number) => `${value > 0 ? "+" : ""}${(value * 100).toFixed(1)}`;
const formatRange = (diff: Difference) => `${points(diff.low)} to ${points(diff.high)}`;

const VERDICTS: Record<Verdict, { title: string; meaning: string }> = {
  hidden: {
    title: "Too few people",
    meaning: "Results about fewer than 5 people are only shown to admins.",
  },
  uneven: {
    title: "Don’t use this result",
    meaning:
      "The groups should be about the same size, and a split like this almost never happens by chance. Something decides who gets counted, so the groups can’t be compared. Look for what, fix it and start again.",
  },
  early: {
    title: "Too early to tell",
    meaning:
      "Wait until both groups are big enough, whatever the numbers say today. Stopping as soon as it looks good finds winners that aren’t.",
  },
  harmful: {
    title: "Something else got worse",
    meaning:
      "More people with the new version ran into errors or slow pages. Find out why before giving it to anyone else.",
  },
  better: { title: "The new version is better", meaning: "Consider giving it to everyone." },
  worse: { title: "The new version is worse", meaning: "Stop it, and keep the usual one." },
  same: {
    title: "No clear difference",
    meaning: "If there is one, it’s probably too small to matter. Keep whichever is simpler.",
  },
};

const STATUS = { OFF: "OFF", RUNNING: "RUNNING", ON: "NEW VERSION FOR EVERYONE" } as const;

function describeState(state: ExperimentState | null) {
  if (!state) return "MADE-UP PEOPLE";
  if (!state.startedAt) return "NEVER STARTED";
  const started = `${STATUS[state.status]} · RUN ${state.run} · STARTED ${formatRelativeTime(state.startedAt).toUpperCase()}`;
  return state.endedAt
    ? `${started} · ENDED ${formatRelativeTime(state.endedAt).toUpperCase()}`
    : `${started} · ${state.share}% TAKE PART`;
}

function Comparison({
  label,
  what,
  data,
  diff,
}: {
  label: string;
  what: "reached" | "errors" | "slow";
  data: QueryResults["experiment"];
  diff: Difference | null;
}) {
  const { usual, new: next } = data.variants;
  return (
    <tr>
      <td>{label}</td>
      <td className="num">{formatShare(shareOf(usual[what], usual.judged))}</td>
      <td className="num">{formatShare(shareOf(next[what], next.judged))}</td>
      <td className="num">{diff ? points(diff.by) : "–"}</td>
      <td className="num">{diff ? formatRange(diff) : "–"}</td>
    </tr>
  );
}

function Results({
  id,
  state,
  data,
  now,
}: {
  id: ExperimentId;
  state: ExperimentState | null;
  data: QueryResults["experiment"];
  now: number;
}) {
  const info = experimentInfo(id);
  const { verdict, goal, errors, slow, needed } = judge(info, data.variants);
  const { usual, new: next } = data.variants;
  const daysRunning = state?.startedAt ? (now - state.startedAt.getTime()) / DAY_MS : 0;
  const weeks = state?.status === "RUNNING" ? weeksLeft(data.variants, needed, daysRunning) : null;

  return (
    <>
      <Lead>
        <strong className={styles.verdict}>{VERDICTS[verdict].title}.</strong>{" "}
        {VERDICTS[verdict].meaning}
        {verdict === "early" ? (
          <>
            {" "}
            Each group needs {formatCount(needed)} people who have been watched for{" "}
            {JUDGED_AFTER_DAYS} days.
            {weeks === null ? "" : ` At this pace, that takes about ${formatCount(weeks)} weeks.`}
          </>
        ) : null}
      </Lead>
      <Table
        head={
          <>
            <th>Share of people</th>
            <th className="num">Usual</th>
            <th className="num">New</th>
            <th className="num">Difference, in points</th>
            <th className="num">Very likely between</th>
          </>
        }
      >
        <Comparison label={info.goal} what="reached" data={data} diff={goal} />
        <Comparison label="Runs into an error" what="errors" data={data} diff={errors} />
        <Comparison
          label={`Waits over ${formatSeconds(SLOW_LOAD_MS / 1000)} for a page`}
          what="slow"
          data={data}
          diff={slow}
        />
        <tr>
          <td>People, watched for {JUDGED_AFTER_DAYS} days</td>
          <td className="num">{formatCount(usual.judged)}</td>
          <td className="num">{formatCount(next.judged)}</td>
          <td />
          <td />
        </tr>
        <tr>
          <td>People, in all</td>
          <td className="num">{formatCount(usual.people)}</td>
          <td className="num">{formatCount(next.people)}</td>
          <td />
          <td />
        </tr>
      </Table>
      {data.mixed ? (
        <p className={styles.foot}>
          {formatCount(data.mixed)} saw both versions and aren’t counted.
        </p>
      ) : null}
    </>
  );
}

export function ExperimentsView({
  experiments,
  canManage,
  now,
}: {
  experiments: ExperimentResult[];
  canManage: boolean;
  now: number;
}) {
  return (
    <>
      <Panel title="How to read this" flush>
        <Lead>
          Half the people taking part see a new version of something, and half see the usual one.
          Chance decides who, so any later difference between the groups comes from the version, or
          from luck. The range says how much could be luck: if it includes 0, there may be no
          difference at all. Even so, about 1 in 13 experiments that change nothing will look as if
          they did. Only people who turned tracking on take part.
        </Lead>
      </Panel>
      {experiments.map(({ id, state, data }) => {
        const info = experimentInfo(id);
        const status = state?.status ?? "OFF";
        return (
          <Panel key={id} title={info.name} meta={describeState(state)} flush>
            <Lead>{info.change}</Lead>
            {data ? (
              <Results id={id} state={state} data={data} now={now} />
            ) : (
              <Lead>
                {state && !state.startedAt
                  ? "No results yet, because it hasn’t been started."
                  : "The results come back once the event platform is on."}
              </Lead>
            )}
            {canManage && state ? (
              <ExperimentControls id={id} status={status} hasRun={state.run > 0} />
            ) : null}
          </Panel>
        );
      })}
    </>
  );
}
