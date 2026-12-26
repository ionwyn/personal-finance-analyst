import { NextResponse } from "next/server";

import { deleteNote, reviewNote } from "@/lib/habits/notes";
import { requirePerson, reviewSchema } from "@/lib/habits/requests";
import { parseJson } from "@/lib/http";

type Context = { params: Promise<{ id: string }> };

const NOT_FOUND = () => NextResponse.json({ error: "Decision not found" }, { status: 404 });

/** Looking back at a decision. */
export async function PATCH(request: Request, { params }: Context) {
  const person = await requirePerson(request);
  if ("error" in person) return person.error;
  const parsed = await parseJson(request, reviewSchema);
  if ("error" in parsed) return parsed.error;

  const { id } = await params;
  if (!(await reviewNote(person.userId, id, parsed.data))) return NOT_FOUND();
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request, { params }: Context) {
  const person = await requirePerson(request);
  if ("error" in person) return person.error;

  const { id } = await params;
  if (!(await deleteNote(person.userId, id))) return NOT_FOUND();
  return NextResponse.json({ ok: true });
}
