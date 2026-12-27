import { createECDH } from "node:crypto";
import { generateRequestDetails } from "web-push";

import { getBaseUrl } from "@/lib/env";
import { logger, safeError } from "@/lib/logger";

/**
 * Sending to a browser goes through its maker, such as Apple or Google. The message is
 * encrypted for that one browser, so they can pass it on but not read it.
 */

/**
 * The makers' own servers. The address comes from whoever turns notifications on, so without
 * this list they could have the app send requests to anywhere.
 */
const PUSH_SERVERS = [
  /^fcm\.googleapis\.com$/, // Chrome, Edge on Android, Samsung Internet, Opera, Brave
  /^jmt17\.google\.com$/, // The same for Chromium and test versions of Chrome
  /^([a-z0-9-]+\.)*push\.apple\.com$/,
  /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)*notify\.windows\.com$/, // Edge
];
const TIMEOUT_MS = 10_000;
const HOUR_S = 60 * 60;

export type PushAddress = { endpoint: string; p256dh: string; auth: string };

export type PushMessage = {
  title: string;
  body: string;
  /** The page it opens. After signing in, only the path and a section of Settings are kept. */
  path: string;
  /** A newer message with the same tag takes the older one's place on the screen. */
  tag?: string;
};

export function isPushServer(address: string): boolean {
  if (!URL.canParse(address)) return false;
  const { protocol, hostname, port, username } = new URL(address);
  return (
    protocol === "https:" && !port && !username && PUSH_SERVERS.some((host) => host.test(hostname))
  );
}

/** The app's own key pair, which browsers check messages against. Null when it isn't set up. */
export function getPushKeys(): { publicKey: string; privateKey: string } | null {
  if (!process.env.PUSH_PRIVATE_KEY) return null;
  const secret = Buffer.from(process.env.PUSH_PRIVATE_KEY, "base64");
  try {
    if (secret.length !== 32) throw new Error("wrong length");
    const pair = createECDH("prime256v1");
    pair.setPrivateKey(secret);
    return {
      publicKey: pair.getPublicKey("base64url"),
      privateKey: secret.toString("base64url"),
    };
  } catch {
    logger.error("PUSH_PRIVATE_KEY isn't a key. Make one with `npm run secrets`.");
    return null;
  }
}

/** Push services want a way to reach whoever runs the app. Its address does, without an email. */
const contact = () => {
  const { protocol, origin } = new URL(getBaseUrl());
  return protocol === "https:" ? origin : "https://example.com";
};

/** "gone" means the browser no longer takes messages here, so its address can be deleted. */
export async function sendPush(
  { endpoint, p256dh, auth }: PushAddress,
  { path, ...message }: PushMessage,
  { urgent }: { urgent: boolean }
): Promise<"sent" | "gone" | "failed"> {
  const keys = getPushKeys();
  if (!keys || !isPushServer(endpoint)) return "failed";

  const { hostname } = new URL(endpoint);
  try {
    const { headers, body } = generateRequestDetails(
      { endpoint, keys: { p256dh, auth } },
      JSON.stringify({ ...message, url: `/signin?next=${encodeURIComponent(path)}` }),
      {
        vapidDetails: { subject: contact(), ...keys },
        // For a phone that's off. After this long, it's old news.
        TTL: (urgent ? 24 : 12) * HOUR_S,
        urgency: urgent ? "high" : "normal",
      }
    );
    // `fetch` works this one out by itself.
    delete headers["Content-Length"];
    const response = await fetch(endpoint, {
      method: "POST",
      headers: Object.entries(headers).map(([name, value]): [string, string] => [
        name,
        String(value),
      ]),
      body: new Uint8Array(body!),
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.ok) return "sent";
    if (response.status === 404 || response.status === 410) return "gone";
    logger.warn({ hostname, status: response.status }, "push message refused");
  } catch (error) {
    logger.warn({ hostname, error: safeError(error) }, "push message not sent");
  }
  return "failed";
}
