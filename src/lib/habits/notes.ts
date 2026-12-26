import { appToday } from "@/lib/app-day";
import { addUtcMonths } from "@/lib/calendar/dates";
import { habitSymbol } from "@/lib/habits/paths";
import type { NewNote, Review } from "@/lib/habits/requests";
import { areHabitsOn, MAX_NOTES } from "@/lib/habits/store";
import { prisma } from "@/lib/prisma";

// ─── The decision journal ───────────────────────────────────────────────────
// Every change names the person as well as the note, so knowing an id isn't enough.

export async function addNote(
  userId: string,
  { reviewInMonths, symbol, ...note }: NewNote
): Promise<"saved" | "off" | "full"> {
  const [on, written] = await Promise.all([
    areHabitsOn(userId),
    prisma.decisionNote.count({ where: { userId } }),
  ]);
  if (!on) return "off";
  if (written >= MAX_NOTES) return "full";
  await prisma.decisionNote.create({
    data: {
      userId,
      ...note,
      symbol: symbol && habitSymbol(symbol),
      reviewOn: addUtcMonths(appToday(), reviewInMonths),
    },
  });
  return "saved";
}

export async function reviewNote(userId: string, id: string, { verdict, lesson }: Review) {
  const { count } = await prisma.decisionNote.updateMany({
    where: { id, userId },
    data: { verdict, lesson: lesson || null, reviewedAt: new Date() },
  });
  return count > 0;
}

export async function deleteNote(userId: string, id: string) {
  const { count } = await prisma.decisionNote.deleteMany({ where: { id, userId } });
  return count > 0;
}
