// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  return url;
});

const mocks = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock("next-auth", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/market-data", () => ({
  getMarketDataService: () => ({ getQuote: async () => ({ price: 1 }) }),
}));

import { POST as recordEvent } from "@/app/api/habits/events/route";
import { DELETE as unwatch } from "@/app/api/watchlist/[symbol]/route";
import { POST as watch } from "@/app/api/watchlist/route";
import { addNote, deleteNote, reviewNote } from "@/lib/habits/notes";
import {
  areHabitsOn,
  deleteHabits,
  exportHabits,
  getHabits,
  recordHabit,
  setHabits,
} from "@/lib/habits/store";
import { prisma } from "@/lib/prisma";

const NOTE = {
  action: "BUY",
  symbol: "shop.to",
  reason: "It keeps growing",
  sureness: "FAIRLY",
  reviewInMonths: 3,
} as const;

describe.skipIf(!databaseUrl)("habits", () => {
  let tenantId: string;
  // They share a workspace. That must not be enough.
  const run = randomUUID().slice(0, 8);
  const me = `habits-me-${run}`;
  const partner = `habits-partner-${run}`;

  beforeAll(async () => {
    const tenant = await prisma.tenant.create({
      data: { slug: `habits-${run}`, name: "Habits test", kind: "PERSONAL" },
    });
    tenantId = tenant.id;
  });
  beforeEach(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [me, partner] } } });
    await prisma.user.createMany({
      data: [me, partner].map((id) => ({ id, tenantId, email: `${id}@example.test` })),
    });
  });
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [me, partner] } } });
    // The routes give each of them a workspace too.
    const slugs = [`habits-${run}`, `user-${me}`, `user-${partner}`];
    await prisma.tenant.deleteMany({ where: { slug: { in: slugs } } });
    await prisma.$disconnect();
  });

  it("saves nothing until it's turned on", async () => {
    expect(await areHabitsOn(me)).toBe(false);
    expect(await recordHabit(me, { kind: "PORTFOLIO_CHECK" })).toBe(false);
    expect(await addNote(me, NOTE)).toBe("off");
    expect(await prisma.habitEvent.count({ where: { userId: me } })).toBe(0);

    await setHabits(me, true);
    expect(await recordHabit(me, { kind: "WATCH_ADDED", symbol: "shop.to" })).toBe(true);
    expect(await prisma.habitEvent.findFirst({ where: { userId: me } })).toMatchObject({
      symbol: "SHOP",
    });
  });

  it("keeps it from someone who shares the workspace", async () => {
    await setHabits(me, true);
    await recordHabit(me, { kind: "WATCH_ADDED", symbol: "SHOP" });
    await addNote(me, NOTE);
    const [note] = (await getHabits(me, tenantId)).notes;
    expect(note).toMatchObject({ symbol: "SHOP", reason: NOTE.reason, verdict: null });

    const theirs = await getHabits(partner, tenantId);
    expect(theirs).toMatchObject({ on: false, hasRecords: false, notes: [] });
    expect(theirs.watching.watched).toEqual([]);
    expect(await exportHabits(partner)).toMatchObject({ events: [], decisions: [] });
    expect(await reviewNote(partner, note.id, { verdict: "RIGHT", lesson: "" })).toBe(false);
    expect(await deleteNote(partner, note.id)).toBe(false);
    await deleteHabits(partner);
    expect((await getHabits(me, tenantId)).notes).toHaveLength(1);
  });

  it("notes watchlist changes for whoever made them, and only once", async () => {
    await setHabits(me, true);
    const send = (body: object) =>
      new Request("https://app.test/api", {
        method: "POST",
        headers: { origin: "https://app.test", host: "app.test" },
        body: JSON.stringify(body),
      });
    const as = (id: string) =>
      mocks.session.mockResolvedValue({ user: { id, email: `${id}@example.test` } });

    // Signing in works out the workspace from the email, so these two get their own.
    as(me);
    expect((await watch(send({ symbol: "SHOP.TO" })))?.status).toBe(200);
    expect((await watch(send({ symbol: "SHOP.TO" })))?.status).toBe(200);
    const params = Promise.resolve({ symbol: "SHOP.TO" });
    expect((await unwatch(send({}), { params }))?.status).toBe(200);
    expect((await unwatch(send({}), { params }))?.status).toBe(404);
    const mine = await exportHabits(me);
    expect(mine.events.map(({ kind, symbol }) => [kind, symbol])).toEqual([
      ["WATCH_ADDED", "SHOP"],
      ["WATCH_REMOVED", "SHOP"],
    ]);

    // Off for them: the watchlist still works, and nothing is noted.
    as(partner);
    expect((await watch(send({ symbol: "SHOP.TO" })))?.status).toBe(200);
    expect((await recordEvent(send({ kind: "PORTFOLIO_CHECK" })))?.status).toBe(403);
    expect((await exportHabits(partner)).events).toEqual([]);
  });

  it("remembers when it was off", async () => {
    await setHabits(me, true, new Date("2026-01-05T12:00:00Z"));
    await setHabits(me, false, new Date("2026-02-05T12:00:00Z"));
    // Clicking twice changes nothing.
    await Promise.all([setHabits(me, true), setHabits(me, true)]);
    const { earlier, onSince } = await exportHabits(me);
    expect(earlier).toEqual([
      { startedAt: new Date("2026-01-05T12:00:00Z"), endedAt: new Date("2026-02-05T12:00:00Z") },
    ]);
    expect(onSince).not.toBeNull();
  });

  it("closes a period once, even when asked twice at the same time", async () => {
    await setHabits(me, true);
    await Promise.all([setHabits(me, false), setHabits(me, false)]);
    expect(await prisma.habitPeriod.count({ where: { userId: me } })).toBe(1);
  });

  it("looks back at a decision and deletes everything", async () => {
    await setHabits(me, true);
    await recordHabit(me, { kind: "RESEARCH", symbol: "TD", seconds: 40 });
    await addNote(me, NOTE);
    const [note] = (await getHabits(me, tenantId)).notes;
    await reviewNote(me, note.id, { verdict: "WRONG", lesson: "Wait for the results" });
    const after = await getHabits(me, tenantId);
    expect(after.notes[0]).toMatchObject({ verdict: "WRONG", lesson: "Wait for the results" });
    expect(after.calibration.judged).toBe(1);

    await deleteHabits(me);
    expect(await getHabits(me, tenantId)).toMatchObject({ on: true, hasRecords: false, notes: [] });
  });
});
