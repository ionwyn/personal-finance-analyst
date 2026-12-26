import type { NextResponse } from "next/server";

import { TICKET_MINUTES } from "@/lib/auth/enrollment";
import { getAuthSettings } from "@/lib/auth/settings";

/** "__Host-" stops other sites on the same domain from setting this cookie. */
const cookieName = () => (getAuthSettings().secure ? "__Host-wyn.ticket" : "wyn.ticket");

export function readTicketCookie(headers: Headers | null | undefined): string | null {
  const name = `${cookieName()}=`;
  const cookies = headers?.get("cookie")?.split(/;\s*/) ?? [];
  return cookies.find((cookie) => cookie.startsWith(name))?.slice(name.length) || null;
}

export function setTicketCookie(response: NextResponse, token: string) {
  response.cookies.set(cookieName(), token, {
    httpOnly: true,
    secure: getAuthSettings().secure,
    sameSite: "strict",
    path: "/",
    maxAge: TICKET_MINUTES * 60,
  });
  return response;
}
