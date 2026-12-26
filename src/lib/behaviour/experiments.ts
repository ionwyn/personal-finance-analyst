import type { AccessRole } from "@/lib/access/permissions";
import { ask, type PlatformOff } from "@/lib/behaviour/ask";
import { type ExperimentState, getExperimentStates } from "@/lib/experiments/experiments";
import { DAY_MS, USAGE_RETENTION_DAYS } from "@/lib/telemetry/contract/events";
import {
  EXPERIMENT_IDS,
  type ExperimentId,
  SIMULATED_RUN,
} from "@/lib/telemetry/contract/experiments";
import type { Dataset, QueryResults } from "@/lib/telemetry/contract/queries";

export type ExperimentResult = {
  id: ExperimentId;
  /** Null for simulated people, whose experiments nobody starts. */
  state: ExperimentState | null;
  /** Null when it has never run, or the platform is off. */
  data: QueryResults["experiment"] | null;
};

const NEVER_STARTED: ExperimentState = {
  status: "OFF",
  run: 0,
  share: 100,
  startedAt: null,
  endedAt: null,
  changedBy: "",
};

/** Every experiment with the results of its latest run. */
export async function loadExperiments(
  role: AccessRole,
  dataset: Dataset,
  now: number
): Promise<{ experiments: ExperimentResult[]; off?: PlatformOff }> {
  const states = dataset === "live" ? await getExperimentStates() : {};
  const answers = await Promise.all(
    EXPERIMENT_IDS.map(async (id) => {
      const state = dataset === "live" ? (states[id] ?? NEVER_STARTED) : null;
      if (state && !state.startedAt) return { result: { id, state, data: null } };
      const { data, off } = await ask(role, dataset, "experiment", {
        experiment: id,
        run: state?.run ?? SIMULATED_RUN,
        from: state?.startedAt?.getTime() ?? now - USAGE_RETENTION_DAYS * DAY_MS,
        to: state?.endedAt?.getTime() ?? now,
        now,
      });
      return { off, result: { id, state, data: data ?? null } };
    })
  );
  return {
    experiments: answers.map((answer) => answer.result),
    off: answers.find((answer) => answer.off)?.off,
  };
}
