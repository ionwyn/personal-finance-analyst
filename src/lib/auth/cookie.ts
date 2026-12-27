import { getAuthSettings } from "@/lib/auth/settings";

/** "__Host-" stops other sites on the same domain from setting this cookie. */
export const cookieName = (name: string) =>
  getAuthSettings().secure ? `__Host-wyn.${name}` : `wyn.${name}`;

export function readCookie(headers: Headers | null | undefined, name: string): string | null {
  const start = `${cookieName(name)}=`;
  const cookies = headers?.get("cookie")?.split(/;\s*/) ?? [];
  return cookies.find((cookie) => cookie.startsWith(start))?.slice(start.length) || null;
}
