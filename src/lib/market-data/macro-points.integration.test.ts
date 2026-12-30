// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  return url;
});

// Holds back what's meant to run after the page, so a test can look at the page first.
const later = vi.hoisted(() => [] as (() => Promise<unknown>)[]);
vi.mock("next/server", () => ({
  after: (task: () => Promise<unknown>) => {
    later.push(task);
  },
}));

import { prisma } from "@/lib/prisma";

import { loadPoints, type Obs } from "./macro-points";

const HOUR_MS = 60 * 60 * 1000;
const RATE = { id: "RATE" };
const JOBS = { id: "JOBS" };

const answer = (value: number) =>
  vi.fn(
    async (defs: { id: string }[]) =>
      new Map<string, Obs[]>(defs.map((def) => [def.id, [{ date: "2026-05-01", value }]]))
  );

async function save(seriesId: string, value: number, hoursAgo: number) {
  const fetchedAt = new Date(Date.now() - hoursAgo * HOUR_MS);
  await prisma.macroPoint.create({ data: { seriesId, date: "2026-05-01", value, fetchedAt } });
}

const values = (series: Obs[][]) => series.map((points) => points.at(-1)?.value ?? null);

describe.skipIf(!databaseUrl)("economic figures", () => {
  beforeEach(async () => {
    later.length = 0;
    await prisma.macroPoint.deleteMany();
    await prisma.marketIntelFetch.deleteMany();
  });
  afterAll(() => prisma.$disconnect());

  it("waits for figures it never had, and keeps them", async () => {
    const ask = answer(3);
    expect(values(await loadPoints([RATE, JOBS], ask))).toEqual([3, 3]);
    expect(values(await loadPoints([RATE, JOBS], ask))).toEqual([3, 3]);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("shows yesterday's at once and has today's for the next visit", async () => {
    await save("RATE", 2, 24);
    const ask = answer(3);
    expect(values(await loadPoints([RATE], ask))).toEqual([2]);
    expect(ask).not.toHaveBeenCalled();

    // Someone else looks before it's done: they don't ask a second time.
    expect(values(await loadPoints([RATE], ask))).toEqual([2]);
    expect(later).toHaveLength(1);

    await later[0]();
    expect(values(await loadPoints([RATE], ask))).toEqual([3]);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("doesn't show figures of more than a week ago without asking first", async () => {
    await save("RATE", 2, 8 * 24);
    expect(values(await loadPoints([RATE], answer(3)))).toEqual([3]);
  });

  it("keeps the old figures when nobody answers, and doesn't make the next visit wait", async () => {
    await save("RATE", 2, 8 * 24);
    const fail = vi.fn(async (): Promise<Map<string, Obs[]>> => {
      throw new Error("too slow");
    });
    expect(values(await loadPoints([RATE], fail))).toEqual([2]);
    expect(values(await loadPoints([RATE], fail))).toEqual([2]);
    expect(fail).toHaveBeenCalledTimes(1);
  });
});
