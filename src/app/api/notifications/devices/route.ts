import { NextResponse } from "next/server";

import { appTimeZone } from "@/lib/app-day";
import { rememberBrowser } from "@/lib/auth/known-browser";
import { parseJson } from "@/lib/http";
import { addDevice, MAX_DEVICES, removeDevices } from "@/lib/notifications/devices";
import { deviceSchema, requirePerson, whichDeviceSchema } from "@/lib/notifications/requests";
import { inVisitorZone } from "@/lib/visitor-zone";

/** Turns notifications on in the browser that asks. */
export async function POST(request: Request) {
  const person = await requirePerson(request);
  if ("error" in person) return person.error;
  const parsed = await parseJson(request, deviceSchema);
  if ("error" in parsed) {
    return NextResponse.json(
      { error: "Notifications don't work in this browser. Try another one." },
      { status: 400 }
    );
  }

  const added = await addDevice(person.userId, parsed.data, {
    userAgent: request.headers.get("user-agent"),
    timeZone: await inVisitorZone(() => appTimeZone()),
  });
  if (!added) {
    return NextResponse.json(
      { error: `Notifications are on in ${MAX_DEVICES} places already. Remove one first.` },
      { status: 409 }
    );
  }
  const response = NextResponse.json({ ok: true });
  // They're signed in here, so signing in here again is no news.
  rememberBrowser(response, person.userId);
  return response;
}

/** Turns them off, in this browser or in another one from the list. */
export async function DELETE(request: Request) {
  const person = await requirePerson(request);
  if ("error" in person) return person.error;
  const parsed = await parseJson(request, whichDeviceSchema);
  if ("error" in parsed) return parsed.error;

  await removeDevices(person.userId, parsed.data);
  return NextResponse.json({ ok: true });
}
