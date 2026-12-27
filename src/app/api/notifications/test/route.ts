import { NextResponse } from "next/server";

import { parseJson } from "@/lib/http";
import { sendTest } from "@/lib/notifications/devices";
import { requirePerson, thisDeviceSchema } from "@/lib/notifications/requests";

/** Sends one to the browser that asks, to show that it works. */
export async function POST(request: Request) {
  const person = await requirePerson(request);
  if ("error" in person) return person.error;
  const parsed = await parseJson(request, thisDeviceSchema);
  if ("error" in parsed) return parsed.error;

  const result = await sendTest(person.userId, parsed.data.endpoint);
  if (result === "sent") return NextResponse.json({ ok: true });
  if (result === "gone") {
    return NextResponse.json(
      { error: "Notifications have stopped working here. Turn them on again.", code: "GONE" },
      { status: 404 }
    );
  }
  return NextResponse.json(
    { error: "That didn't go through. Try again, or turn notifications off and on here." },
    { status: 502 }
  );
}
