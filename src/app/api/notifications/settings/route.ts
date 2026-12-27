import { NextResponse } from "next/server";

import { parseJson } from "@/lib/http";
import { saveChoices } from "@/lib/notifications/devices";
import { choicesSchema, requirePerson } from "@/lib/notifications/requests";

export async function PATCH(request: Request) {
  const person = await requirePerson(request);
  if ("error" in person) return person.error;
  const parsed = await parseJson(request, choicesSchema);
  if ("error" in parsed) return parsed.error;

  await saveChoices(person.userId, parsed.data);
  return NextResponse.json({ ok: true });
}
