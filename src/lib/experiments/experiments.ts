import type { Experiment as StoredExperiment } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { getActorId } from "@/lib/telemetry/consent";
import { assignVariant } from "@/lib/telemetry/contract/assign";
import {
  EXPERIMENT_IDS,
  type ExperimentId,
  type Share,
  type Variant,
} from "@/lib/telemetry/contract/experiments";

// ─── Which version people get ───────────────────────────────────────────────

/** `run` is null once the new version is for everyone: then there is nothing to measure. */
export type Assignment = { variant: Variant; run: number | null };
export type Assignments = Partial<Record<ExperimentId, Assignment>>;

/**
 * Only people with usage tracking on take part, since nobody else can be measured. The
 * others get the usual version until an experiment is over and its new version is on.
 */
export function assign(
  experiments: Pick<StoredExperiment, "id" | "status" | "run" | "share">[],
  actorId: string | null
): Assignments {
  const assignments: Assignments = {};
  for (const { id, status, run, share } of experiments) {
    // A row can outlive the experiment it was for.
    const known = EXPERIMENT_IDS.find((candidate) => candidate === id);
    if (!known) continue;
    if (status === "ON") assignments[known] = { variant: "new", run: null };
    if (status !== "RUNNING" || !actorId) continue;
    const variant = assignVariant(actorId, known, run, share);
    if (variant) assignments[known] = { variant, run };
  }
  return assignments;
}

export async function getAssignments(userId: string): Promise<Assignments> {
  const [experiments, actorId] = await Promise.all([
    prisma.experiment.findMany({ where: { status: { not: "OFF" } } }),
    getActorId(userId),
  ]);
  return assign(experiments, actorId);
}

// ─── Starting and stopping ──────────────────────────────────────────────────

export type ExperimentState = Pick<
  StoredExperiment,
  "status" | "run" | "share" | "startedAt" | "endedAt" | "changedBy"
>;

export async function getExperimentStates(): Promise<Partial<Record<string, ExperimentState>>> {
  const rows = await prisma.experiment.findMany();
  return Object.fromEntries(rows.map(({ id, ...state }) => [id, state]));
}

export type ExperimentAction =
  | { action: "start"; share: Share }
  /** Back to the usual version for everyone. */
  | { action: "stop" }
  /** The new version for everyone. */
  | { action: "ship" };

/** False when it is already the case, or somebody else was quicker. */
export async function changeExperiment(
  id: ExperimentId,
  change: ExperimentAction,
  changedBy: string
): Promise<boolean> {
  const now = new Date();
  if (change.action === "start") {
    await prisma.experiment.createMany({ data: [{ id, changedBy }], skipDuplicates: true });
    const { count } = await prisma.experiment.updateMany({
      where: { id, status: { not: "RUNNING" } },
      data: {
        status: "RUNNING",
        run: { increment: 1 },
        share: change.share,
        startedAt: now,
        endedAt: null,
        changedBy,
      },
    });
    return count > 0;
  }

  const status = change.action === "ship" ? "ON" : "OFF";
  // A new version can only be given to everyone after it has run at least once.
  const where = { id, run: { gt: 0 }, status: { not: status } } as const;
  const [ended, changed] = await prisma.$transaction([
    prisma.experiment.updateMany({
      where: { ...where, status: "RUNNING" },
      data: { status, endedAt: now, changedBy },
    }),
    prisma.experiment.updateMany({ where, data: { status, changedBy } }),
  ]);
  return ended.count + changed.count > 0;
}
