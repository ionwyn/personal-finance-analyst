import type { NextResponse } from "next/server";

import { cookieName, readCookie } from "@/lib/auth/cookie";
import { TICKET_MINUTES } from "@/lib/auth/enrollment";
import { getAuthSettings } from "@/lib/auth/settings";

const NAME = "ticket";

export const readTicketCookie = (headers: Headers | null | undefined) => readCookie(headers, NAME);

export function setTicketCookie(response: NextResponse, token: string) {
  response.cookies.set(cookieName(NAME), token, {
    httpOnly: true,
    secure: getAuthSettings().secure,
    sameSite: "strict",
    path: "/",
    maxAge: TICKET_MINUTES * 60,
  });
  return response;
}
