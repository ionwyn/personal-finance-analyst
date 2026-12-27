import { after } from "next/server";

import { describeDevice } from "@/lib/auth/device";
import { logger, safeError } from "@/lib/logger";
import { sendToPerson, wantsToHear } from "@/lib/notifications/devices";

type SecurityNews = "recovery-code-used" | "passkey-added" | "passkey-removed" | "new-browser";

const WORDS: Record<SecurityNews, (device: string) => { title: string; what: string }> = {
  "recovery-code-used": (device) => ({
    title: "Your recovery code was used",
    what: `It made a new passkey, with ${device}.`,
  }),
  "passkey-added": (device) => ({
    title: "A passkey was added to your account",
    what: `It was made with ${device}.`,
  }),
  "passkey-removed": (device) => ({
    title: "A passkey was removed from your account",
    what: `It was removed with ${device}.`,
  }),
  "new-browser": (device) => ({
    title: "New sign-in to your account",
    what: `With ${device}, in a browser the app doesn't recognise.`,
  }),
};

export function describeSecurityNews(news: SecurityNews, userAgent: string | null | undefined) {
  const { title, what } = WORDS[news](describeDevice(userAgent).replace(/^Unknown/, "an unknown"));
  return { title, body: `${what} Not you? Check your passkeys.`, path: "/app/settings?s=security" };
}

/** Tells someone about their sign-in, at any hour. Runs after the answer, so nobody waits for it. */
export function tellAboutSecurity(
  userId: string,
  news: SecurityNews,
  headers: Headers | null | undefined
) {
  const message = describeSecurityNews(news, headers?.get("user-agent"));
  after(async () => {
    try {
      if (await wantsToHear(userId, "security")) {
        await sendToPerson(userId, message, { urgent: true });
      }
    } catch (error) {
      logger.error({ error: safeError(error), news }, "security notification not sent");
    }
  });
}
