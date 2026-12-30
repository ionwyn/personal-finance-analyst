import { after } from "next/server";

import { logger, safeError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

import { askedRecently, noteAsked } from "./asked";

// Saved figures of economic series (MacroPoint), whoever publishes them.

const DAY_MS = 24 * 60 * 60 * 1000;
const REFRESH_AFTER_MS = DAY_MS / 2;
/** Figures older than this aren't shown without asking for new ones first. */
const TOO_OLD_MS = 7 * DAY_MS;

export type Obs = { date: string; value: number };

/**
 * Points for each series, oldest first. These figures change once a day at most, so yesterday's
 * are shown right away and new ones are fetched after the page is sent.
 */
export async function loadPoints<Def extends { id: string }>(
  defs: Def[],
  fetchPoints: (defs: Def[]) => Promise<Map<string, Obs[]>>
): Promise<Obs[][]> {
  const rows = await prisma.macroPoint.findMany({
    where: { seriesId: { in: defs.map((def) => def.id) } },
    orderBy: { date: "asc" },
  });
  const points = new Map<string, Obs[]>(defs.map((def) => [def.id, []]));
  const fetchedAt = new Map<string, number>();
  for (const row of rows) {
    points.get(row.seriesId)?.push({ date: row.date, value: row.value.toNumber() });
    fetchedAt.set(
      row.seriesId,
      Math.max(fetchedAt.get(row.seriesId) ?? 0, row.fetchedAt.getTime())
    );
  }

  const age = (def: Def) => Date.now() - (fetchedAt.get(def.id) ?? 0);
  const old = defs.filter((def) => age(def) >= REFRESH_AFTER_MS);
  const asked = await askedRecently("macro", ids(old));
  const due = old.filter((def) => !asked.has(def.id));

  const canWait = due.filter((def) => age(def) < TOO_OLD_MS);
  if (canWait.length > 0) {
    // Noted first, so that other visits don't ask as well.
    await noteAsked("macro", ids(canWait));
    await afterThePage(() => refresh(canWait, fetchPoints));
  }

  const neededNow = due.filter((def) => age(def) >= TOO_OLD_MS);
  if (neededNow.length > 0) {
    const fresh = await refresh(neededNow, fetchPoints);
    for (const [id, obs] of fresh) points.set(id, obs);
    await noteAsked(
      "macro",
      ids(neededNow).filter((id) => !fresh.has(id))
    );
  }

  return defs.map((def) => points.get(def.id)!);
}

const ids = (defs: { id: string }[]) => defs.map((def) => def.id);

/** Fetches and saves. Answers only the series it got something for. */
async function refresh<Def extends { id: string }>(
  defs: Def[],
  fetchPoints: (defs: Def[]) => Promise<Map<string, Obs[]>>
): Promise<Map<string, Obs[]>> {
  const saved = new Map<string, Obs[]>();
  try {
    const fetched = await fetchPoints(defs);
    for (const [seriesId, obs] of fetched) {
      if (obs.length === 0) continue;
      // Recent figures get revised, so everything in the fetched period is replaced.
      await prisma.$transaction([
        prisma.macroPoint.deleteMany({ where: { seriesId, date: { gte: obs[0].date } } }),
        prisma.macroPoint.createMany({
          data: obs.map((o) => ({ seriesId, date: o.date, value: o.value })),
          skipDuplicates: true,
        }),
      ]);
      saved.set(seriesId, obs);
    }
  } catch (error) {
    logger.warn({ series: ids(defs), error: safeError(error) }, "economic figures refresh failed");
  }
  return saved;
}

/** Scripts have no page to come after, so there it runs right away. */
async function afterThePage(task: () => Promise<unknown>): Promise<void> {
  try {
    after(task);
  } catch {
    await task();
  }
}
