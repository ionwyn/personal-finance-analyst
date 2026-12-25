import { normalizePath } from "@/lib/telemetry/contract/paths";

// ─── What may leave the process in a trace ──────────────────────────────────
// Next.js and Prisma attach URLs to spans on their own. Ours would include
// search text, ticker symbols, and — for providers that take the key as a query
// parameter (FRED, FMP, Finnhub) — live API keys. Everything exported passes
// through here first.

type AttributeValue = unknown;

const URL_KEYS = new Set(["http.url", "url.full", "http.target", "url.path", "next.span_name"]);
const DROPPED_KEYS = new Set([
  "url.query",
  "exception.message",
  "exception.stacktrace",
  "http.user_agent",
  "user_agent.original",
  "http.client_ip",
  "client.address",
  "net.peer.ip",
]);

const ABSOLUTE_URL = /https?:\/\/[^\s"']+/g;
const APP_PATH = /(^|\s)(\/[^\s"']*)/g;

/** External URLs keep only their host; app paths keep only the route's shape. */
export function scrubText(value: string): string {
  return value
    .replace(ABSOLUTE_URL, (url) => {
      try {
        const { protocol, host } = new URL(url);
        return `${protocol}//${host}`;
      } catch {
        return "[url]";
      }
    })
    .replace(APP_PATH, (_, before: string, path: string) => `${before}${scrubPath(path)}`);
}

/** Next.js names routes by pattern (/app/portfolio/[symbol]); those are already safe. */
function scrubPath(path: string): string {
  const isRoutePattern = path.includes("[") && !/[?#%]/.test(path);
  return isRoutePattern ? path : normalizePath(path);
}

export function scrubAttributes(
  attributes: Record<string, AttributeValue>
): Record<string, AttributeValue> {
  const clean: Record<string, AttributeValue> = {};
  for (const [key, value] of Object.entries(attributes)) {
    if (DROPPED_KEYS.has(key)) continue;
    clean[key] = URL_KEYS.has(key) && typeof value === "string" ? scrubText(value) : value;
  }
  return clean;
}
