import { NextResponse } from "next/server";

import { requirePerson, switchSchema } from "@/lib/habits/requests";
import { deleteHabits, setHabits } from "@/lib/habits/store";
import { parseJson } from "@/lib/http";

/** Turns recording on or off. */
export async function PUT(request: Request) {
  const person = await requirePerson(request);
  if ("error" in person) return person.error;
  const parsed = await parseJson(request, switchSchema);
  if ("error" in parsed) return parsed.error;

  await setHabits(person.userId, parsed.data.on);
  return NextResponse.json({ on: parsed.data.on });
}

/** Deletes everything, decisions included. */
export async function DELETE(request: Request) {
  const person = await requirePerson(request);
  if ("error" in person) return person.error;

  await deleteHabits(person.userId);
  return NextResponse.json({ ok: true });
}
