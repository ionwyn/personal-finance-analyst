import { requireEnv } from "@/lib/env";

/** The demo needs none of these, because nobody signs in there. */
export const AUTH_SETTINGS = ["APP_URL", "PASSKEY_DOMAIN", "AUTH_SECRET"] as const;

export type AuthSettings = {
  /** The only address passkeys may be used from. */
  origin: string;
  /** What passkeys belong to. Changing it means everyone has to make a new one. */
  passkeyDomain: string;
  secret: string;
  /** False only for local development over plain http. */
  secure: boolean;
};

/** Throws when something is missing or unsafe, so sign-in never runs on a guess. */
export function getAuthSettings(): AuthSettings {
  const { origin, protocol, hostname } = new URL(requireEnv("APP_URL"));
  const secure = protocol === "https:";
  if (!secure && hostname !== "localhost") throw new Error("APP_URL must start with https://");

  const secret = requireEnv("AUTH_SECRET");
  if (secret.length < 32) {
    throw new Error("AUTH_SECRET is too short. Make one with `npm run secrets`.");
  }
  return { origin, secret, secure, passkeyDomain: requireEnv("PASSKEY_DOMAIN") };
}

/** Why sign-in can't run here, or null when it can. */
export function authSettingsProblem(): string | null {
  try {
    getAuthSettings();
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : "Sign-in settings are invalid.";
  }
}
