import {
  type ExperimentResult,
  ExperimentsView,
} from "@/components/features/behaviour/experiments-view";
import { PlatformOffPanel } from "@/components/features/behaviour/parts";
import { requirePagePermission } from "@/lib/access/page";
import { can } from "@/lib/access/permissions";
import { ask } from "@/lib/behaviour/ask";
import { readFilters, type SearchParams, untilNow } from "@/lib/behaviour/filters";
import { type ExperimentState, getExperimentStates } from "@/lib/experiments/experiments";
import { DAY_MS, USAGE_RETENTION_DAYS } from "@/lib/telemetry/contract/events";
import { EXPERIMENT_IDS, SIMULATED_RUN } from "@/lib/telemetry/contract/experiments";

type Props = { searchParams: Promise<SearchParams> };

const NEVER_STARTED: ExperimentState = {
  status: "OFF",
  run: 0,
  share: 100,
  startedAt: null,
  endedAt: null,
  changedBy: "",
};

export default async function BehaviourExperimentsPage({ searchParams }: Props) {
  const { actor } = await requirePagePermission("analytics:read");
  const { dataset } = readFilters(await searchParams);
  const { to: now } = untilNow();
  const states = dataset === "live" ? await getExperimentStates() : {};

  const answers = await Promise.all(
    EXPERIMENT_IDS.map(async (id) => {
      const state = dataset === "live" ? (states[id] ?? NEVER_STARTED) : null;
      if (state && !state.startedAt) return { result: { id, state, data: null } };
      const { data, off } = await ask(actor.role, dataset, "experiment", {
        experiment: id,
        run: state?.run ?? SIMULATED_RUN,
        from: state?.startedAt?.getTime() ?? now - USAGE_RETENTION_DAYS * DAY_MS,
        to: state?.endedAt?.getTime() ?? now,
        now,
      });
      return { off, result: { id, state, data: data ?? null } satisfies ExperimentResult };
    })
  );
  const off = answers.find((answer) => answer.off)?.off;
  return (
    <>
      {off ? <PlatformOffPanel off={off} /> : null}
      <ExperimentsView
        experiments={answers.map((answer) => answer.result)}
        canManage={can(actor.role, "experiments:manage")}
        now={now}
      />
    </>
  );
}
