import { createHash } from "node:crypto";

import type { ExperimentId, Variant } from "./experiments";

/**
 * Which version someone gets, or null when they aren't in the experiment. Worked out
 * from their random id, so it stays the same on every page and device without being
 * stored. Each run mixes people anew, and being in one experiment says nothing about
 * the next. Server only, like signing.ts.
 */
export function assignVariant(
  actorId: string,
  experiment: ExperimentId,
  run: number,
  /** How many people take part, in percent. */
  share = 100
): Variant | null {
  const digest = createHash("sha256").update(`${experiment}:${run}:${actorId}`).digest();
  // Two separate parts of the hash, so that taking part doesn't affect the version.
  if ((digest.readUInt32BE(0) / 2 ** 32) * 100 >= share) return null;
  return digest.readUInt32BE(4) % 2 === 0 ? "usual" : "new";
}
