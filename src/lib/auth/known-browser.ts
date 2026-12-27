import { createHmac } from "node:crypto";

import { cookieName, readCookie } from "@/lib/auth/cookie";
import { getAuthSettings } from "@/lib/auth/settings";

/**
 * Remembers in the browser itself that someone signed in there before, so that a sign-in
 * anywhere else can be pointed out to them. It opens nothing. Each person has a cookie of
 * their own, because two people can use one browser.
 */

/** The longest that browsers keep a cookie. Every sign-in starts it again. */
const MAX_AGE_S = 400 * 24 * 60 * 60;

function cookieFor(userId: string) {
  const proof = createHmac("sha256", getAuthSettings().secret)
    .update(`known-browser:${userId}`)
    .digest("base64url");
  return { name: `known.${proof.slice(0, 8)}`, value: proof.slice(8) };
}

export function isKnownBrowser(headers: Headers, userId: string): boolean {
  const { name, value } = cookieFor(userId);
  return readCookie(headers, name) === value;
}

export function rememberBrowser(response: Response, userId: string) {
  const { name, value } = cookieFor(userId);
  const secure = getAuthSettings().secure ? "; Secure" : "";
  response.headers.append(
    "set-cookie",
    `${cookieName(name)}=${value}; Path=/; Max-Age=${MAX_AGE_S}; HttpOnly; SameSite=Strict${secure}`
  );
}
