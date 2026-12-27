import { type Prisma, SyncSource } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { recoverStuckSyncRuns, takeScheduledTurn } from "@/lib/plaid/sync";

/** Enough to get through many people, without all of them asking the database at once. */
const WORKSPACES_AT_ONCE = 4;

export type ScheduledRun = NonNullable<Awaited<ReturnType<typeof takeScheduledTurn>>>;

/**
 * Takes the next bank that hasn't had its turn since `since`, longest ago first. The bank is
 * marked in the same step, so two copies of the job never take the same one, and one that
 * breaks the job isn't tried again until everyone else has had a turn.
 */
export async function takeNextBank(
  since: Date,
  busyWorkspaces: string[],
  db: Pick<Prisma.TransactionClient, "$queryRaw"> = prisma
): Promise<{ id: string; tenantId: string } | null> {
  const [bank] = await db.$queryRaw<{ id: string; tenantId: string }[]>`
    UPDATE "PlaidItem" SET "scheduledSyncAt" = ${new Date()} WHERE "id" = (
      SELECT "id" FROM "PlaidItem"
      WHERE "status" <> 'DISCONNECTED'
        AND ("scheduledSyncAt" IS NULL OR "scheduledSyncAt" < ${since})
        AND "tenantId" <> ALL(${busyWorkspaces})
      ORDER BY "scheduledSyncAt" NULLS FIRST, "createdAt"
      LIMIT 1 FOR UPDATE SKIP LOCKED
    ) RETURNING "id", "tenantId"`;
  return bank ?? null;
}

/**
 * Syncs every bank that hasn't had its turn since `since`, and stops starting new ones when
 * `isTimeUp`. Banks of one workspace go one after another, because each of them may redraw
 * that workspace's pay cycles.
 */
export async function syncBanks({
  since = new Date(),
  isTimeUp = () => false,
  source = SyncSource.SCHEDULED,
}: { since?: Date; isTimeUp?: () => boolean; source?: SyncSource } = {}): Promise<ScheduledRun[]> {
  await recoverStuckSyncRuns();

  const runs: ScheduledRun[] = [];
  const busy = new Map<string, Promise<void>>();
  for (;;) {
    const bank =
      busy.size < WORKSPACES_AT_ONCE && !isTimeUp()
        ? await takeNextBank(since, [...busy.keys()])
        : null;
    if (bank) {
      const turn = takeScheduledTurn(bank.id, source).then((run) => {
        if (run) runs.push(run);
        busy.delete(bank.tenantId);
      });
      // The race below reports a failure. This keeps a second one from crashing the server.
      turn.catch(() => {});
      busy.set(bank.tenantId, turn);
    } else if (busy.size > 0) {
      await Promise.race(busy.values());
    } else {
      return runs;
    }
  }
}
