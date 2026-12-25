import type { AccessRole } from "@/lib/access/permissions";
import { countWaiting } from "@/lib/behaviour/outbox";
import { hideSmallGroups } from "@/lib/behaviour/small-groups";
import { logger, safeError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import type {
  Dataset,
  QueryName,
  QueryParams,
  QueryResults,
} from "@/lib/telemetry/contract/queries";
import { callPlatform, isPlatformConfigured, PlatformUnavailable } from "@/lib/telemetry/platform";

export type PlatformOff = {
  configured: boolean;
  /** When it last took events from this app. */
  lastSentAt: Date | null;
  /** Events that will be sent once it is back. */
  waiting: number;
};

export type Answer<T> = { data: T; off?: undefined } | { data?: undefined; off: PlatformOff };

async function describeOff(): Promise<PlatformOff> {
  const [sent, waiting] = await Promise.all([
    prisma.usageEvent.aggregate({ _max: { forwardedAt: true } }),
    countWaiting(),
  ]);
  return { configured: isPlatformConfigured(), lastSentAt: sent._max.forwardedAt, waiting };
}

/** Only these roles see exact numbers however few people they are about. */
const SEES_EVERYTHING: readonly AccessRole[] = ["ADMIN", "OWNER"];

/**
 * Asks the event platform. The caller has already checked `analytics:read`; the role
 * decides whether small groups of real people are hidden.
 */
export async function ask<N extends QueryName>(
  role: AccessRole,
  dataset: Dataset,
  name: N,
  params: QueryParams<N>
): Promise<Answer<QueryResults[N]>> {
  try {
    const result = await callPlatform<QueryResults[N]>(
      "POST",
      "/v1/query",
      { name, dataset, params },
      20_000
    );
    const exact = dataset === "sim" || SEES_EVERYTHING.includes(role);
    return { data: exact ? result : hideSmallGroups(name, result) };
  } catch (error) {
    if (!(error instanceof PlatformUnavailable)) throw error;
    if (isPlatformConfigured()) logger.warn({ error: safeError(error), name }, "no dashboard data");
    return { off: await describeOff() };
  }
}
