import { prisma } from "@/lib/prisma";
import { EVENT_VERSION } from "@/lib/telemetry/contract/events";

/** Events the platform should get but doesn't have yet. */
export const countWaiting = () =>
  prisma.usageEvent.count({
    where: { forwardedAt: null, version: EVENT_VERSION, actor: { enabled: true } },
  });

export async function getOutboxStatus() {
  const [waiting, stored, size] = await Promise.all([
    countWaiting(),
    prisma.usageEvent.count(),
    prisma.$queryRaw<{ bytes: bigint }[]>`
      SELECT pg_total_relation_size('"UsageEvent"') AS bytes`,
  ]);
  return { waiting, stored, bytes: Number(size[0].bytes) };
}
