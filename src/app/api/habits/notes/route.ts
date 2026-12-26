import { NextResponse } from "next/server";

import { addNote } from "@/lib/habits/notes";
import { habitsAreOff, noteSchema, requirePerson } from "@/lib/habits/requests";
import { MAX_NOTES } from "@/lib/habits/store";
import { parseJson } from "@/lib/http";
import { inVisitorZone } from "@/lib/visitor-zone";

export async function POST(request: Request) {
  const person = await requirePerson(request);
  if ("error" in person) return person.error;
  const parsed = await parseJson(request, noteSchema);
  if ("error" in parsed) return parsed.error;

  const result = await inVisitorZone(() => addNote(person.userId, parsed.data));
  if (result === "off") return habitsAreOff();
  if (result === "full") {
    return NextResponse.json(
      { error: `There’s room for ${MAX_NOTES} decisions. Delete some to write more.` },
      { status: 400 }
    );
  }
  return NextResponse.json({ ok: true });
}
