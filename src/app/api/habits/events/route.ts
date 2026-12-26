import { NextResponse } from "next/server";

import { eventSchema, habitsAreOff, requirePerson } from "@/lib/habits/requests";
import { recordHabit } from "@/lib/habits/store";
import { parseJson } from "@/lib/http";

export async function POST(request: Request) {
  const person = await requirePerson(request);
  if ("error" in person) return person.error;
  const parsed = await parseJson(request, eventSchema);
  if ("error" in parsed) return parsed.error;

  // A tab opened before they turned this off may still be sending.
  if (!(await recordHabit(person.userId, parsed.data))) return habitsAreOff();
  return NextResponse.json({ ok: true });
}
