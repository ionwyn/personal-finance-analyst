import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient } from "better-auth/client";

import { ApiError } from "@/lib/client-api";
import { claimNotifications, turnOffNotifications } from "@/lib/notifications/browser";
import { claimOfflineSnapshots, clearOfflineSnapshots } from "@/lib/pwa/offline-snapshots";

const library = createAuthClient({ plugins: [passkeyClient()] });

const UNREACHABLE = "Couldn't reach the app. Check your connection and try again.";

/** Chrome keeps apps it installed on a Mac away from passkeys saved in Apple Passwords. */
const isChromeAppOnMac = () =>
  window.matchMedia("(display-mode: standalone)").matches &&
  /Macintosh.*Chrome\//.test(navigator.userAgent);

/** The browser says little on purpose: "cancelled" can also mean there was no passkey. */
const NOT_FINISHED = new Set([
  "AUTH_CANCELLED",
  "ERROR_CEREMONY_ABORTED",
  "ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY",
]);

/** Some security keys can only do this if it's asked for when the passkey is made. */
const LOCKS_OFFLINE_COPIES = { prf: {} } as object;

type LibraryError = { status: number; code?: string; message?: string; error?: string };

function explain(problem: LibraryError, notFinished: string): ApiError {
  const { code, status } = problem;
  const say = (message: string) => new ApiError(message, code);

  if (code && NOT_FINISHED.has(code)) return say(notFinished);
  if (code === "PASSKEY_NOT_FOUND") {
    return say("That passkey no longer works here. Choose another one, or use your recovery code.");
  }
  if (code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED") {
    return say("There's already a passkey for you here. Use it to sign in.");
  }
  if (status === 429) return say("Too many tries. Wait a minute, then try again.");
  // These are the app's own words, not the library's.
  if (status === 403) return say(problem.error ?? problem.message ?? "That isn't allowed.");
  return say("That didn't work. Try again.");
}

function assertPasskeySupport() {
  if (typeof window.PublicKeyCredential === "undefined") {
    throw new ApiError("This browser can't use passkeys. Update it, or try another one.");
  }
}

/** Asks for a passkey. Safari allows this only from a click or a tap. */
export async function signInWithPasskey() {
  assertPasskeySupport();
  const { data, error } = await library.signIn.passkey().catch(() => {
    throw new ApiError(UNREACHABLE);
  });
  if (error) {
    throw explain(
      error,
      isChromeAppOnMac()
        ? "No passkey was used. This installed app can't use passkeys saved in Apple Passwords. Open the app in Safari or a Chrome tab instead."
        : "No passkey was used. Try again."
    );
  }
  await claimBrowser(data.user.id);
}

/** What someone else left in this browser isn't for whoever signs in now. */
const claimBrowser = (userId: string) =>
  Promise.allSettled([claimOfflineSnapshots(userId), claimNotifications(userId)]);

/** `signIn` is for someone holding a setup link or recovery code, who has no session yet. */
export async function createPasskey({ signIn }: { signIn: boolean }) {
  assertPasskeySupport();
  const { data, error } = await library.passkey
    .addPasskey({ createSession: signIn, extensions: LOCKS_OFFLINE_COPIES })
    .catch(() => {
      throw new ApiError(UNREACHABLE);
    });
  if (error) {
    throw explain(
      error,
      "No passkey was made. Try again. If this device already has one for this app, use it to sign in instead."
    );
  }
  if (signIn) await claimBrowser(data.userId);
}

export async function signOut() {
  // While still signed in, or the app wouldn't know whose they are.
  await turnOffNotifications().catch(() => undefined);
  await clearOfflineSnapshots().catch(() => undefined);
  const { error } = await library.signOut().catch(() => ({ error: true }));
  if (error) throw new ApiError("Couldn't sign out. Check your connection and try again.");
  window.location.replace("/signin");
}
