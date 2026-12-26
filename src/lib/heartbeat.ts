import { logger, safeError } from "@/lib/logger";

/**
 * Tells an outside monitor how a scheduled job went, so that it can send an email
 * when a job fails or never runs. Does nothing until the job's address is set.
 * Add `/fail` to report a failure, as Healthchecks.io and Better Stack expect.
 */
export async function sendHeartbeat(url: string | undefined, ok: boolean) {
  if (!url) return;

  try {
    const target = ok ? url : `${url.replace(/\/$/, "")}/fail`;
    const response = await fetch(target, { signal: AbortSignal.timeout(5_000) });
    if (!response.ok) logger.warn({ status: response.status }, "heartbeat rejected");
  } catch (error) {
    // The job's result stands whether or not the monitor heard about it.
    logger.warn({ error: safeError(error).name }, "heartbeat failed");
  }
}
