import type { People } from "@/lib/telemetry/contract/queries";

export const HIDDEN = "<5";

const whole = new Intl.NumberFormat("en");
export const formatCount = (count: People) => (count === null ? HIDDEN : whole.format(count));

export const formatPeople = (count: People) =>
  `${formatCount(count)} ${count === 1 ? "person" : "people"}`;

/** Null when it would divide by nothing, or by something hidden. */
export const shareOf = (part: People, total: People) =>
  part === null || total === null || total === 0 ? null : part / total;

export function formatShare(share: number | null) {
  if (share === null) return "–";
  if (share > 0 && share < 0.1) return `${(share * 100).toFixed(1)}%`;
  return `${Math.round(share * 100)}%`;
}

export function formatSeconds(seconds: number) {
  if (seconds < 1) return `${Math.round(seconds * 1000)} ms`;
  if (seconds < 10) return `${Number(seconds.toFixed(1))} s`;
  if (seconds < 60) return `${Math.round(seconds)} s`;
  if (seconds < 3_600) return `${Math.floor(seconds / 60)} min ${Math.round(seconds % 60)} s`;
  if (seconds < 86_400) return `${(seconds / 3_600).toFixed(1)} h`;
  return `${(seconds / 86_400).toFixed(1)} days`;
}

export const formatBytes = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
