/** From NIST SP 800-63B-4, for sign-ins that need two factors. Shared with the browser. */

/** A day after signing in, everyone signs in again, however active they are. */
export const SESSION_SECONDS = 24 * 60 * 60;

/** Without a tap, click or key press for this long, the app locks. */
export const IDLE_MS = 60 * 60_000;

/** How recently a passkey must have been used for a sensitive action. */
export const FRESH_MS = 5 * 60_000;

/** The browser reports activity at most this often. */
export const REPORT_EVERY_MS = 5 * 60_000;
