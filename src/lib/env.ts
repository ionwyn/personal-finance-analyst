import { z } from "zod";

const plaidEnvSchema = z.enum(["sandbox", "development", "production"]);

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export function optionalCsv(name: string): string[] {
  return (process.env[name] ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
}

export function getPlaidEnv() {
  return plaidEnvSchema.parse(process.env.PLAID_ENV ?? "sandbox");
}

/**
 * Cost kill-switch for the Plaid Recurring Transactions fetch. Defaults ON; set
 * `ENABLE_PLAID_RECURRING=false` to stop every live recurring call (cost → 0)
 * without a redeploy. The daily fetch gate already bounds the spend; this is the
 * hard off-switch.
 */
export function isPlaidRecurringEnabled(): boolean {
  return process.env.ENABLE_PLAID_RECURRING !== "false";
}

export type DeploymentMode = "private" | "demo";

/**
 * Which kind of deployment this instance is. `private` (default) is the owner's
 * real workspace behind a passkey; `demo` is the public, sandbox-only build
 * that must never hold or reach real financial data. Set via `DEPLOYMENT_MODE`.
 */
export function getDeploymentMode(): DeploymentMode {
  return process.env.DEPLOYMENT_MODE === "demo" ? "demo" : "private";
}

/** Twelve Data API key (used for FX rates). Throws when missing at call time. */
export function getTwelveDataApiKey(): string {
  return requireEnv("TWELVEDATA_API_KEY");
}

/** FRED API key (macro series: yields, CPI, policy rate). Throws when missing. */
export function getFredApiKey(): string {
  return requireEnv("FRED_API_KEY");
}

/** Financial Modeling Prep key (optional fallback provider). Null when unset. */
export function getFmpApiKey(): string | null {
  return process.env.FMP_API_KEY || null;
}

/** Alpha Vantage key (optional fallback provider). Null when unset. */
export function getAlphaVantageApiKey(): string | null {
  return process.env.ALPHA_VANTAGE_API_KEY || null;
}

/** Finnhub key (earnings surprises, rec trends, insider activity, peers). */
export function getFinnhubApiKey(): string | null {
  return process.env.FINNHUB_API_KEY || null;
}

/** Vala-Fi key (supply-chain graph: suppliers/customers/competitors, exposure,
 *  impact, path-finding, portfolio monitoring). Null when unset → the supply
 *  chain feature degrades to cached-only. */
export function getValafiApiKey(): string | null {
  return process.env.VALAFI_API_KEY || null;
}

/** Contact string for SEC EDGAR's required User-Agent header. */
export function getEdgarUserAgent(): string {
  const contact = optionalCsv("ADMIN_EMAILS")[0] ?? "unspecified-contact";
  return `personal-finance-dashboard/1.0 (${contact})`;
}

/** Base URL of the local Ollama server. Defaults to the standard local port. */
export function getOllamaBaseUrl(): string {
  return (process.env.OLLAMA_BASE_URL ?? "http://localhost:11434").replace(/\/$/, "");
}

/** Ollama model used by the local AI assistant. */
export function getOllamaModel(): string {
  return process.env.OLLAMA_MODEL ?? "qwen2.5:7b";
}

/**
 * How many tokens Ollama reads at once. Its own default can be as low as 4096,
 * and it drops the start of a longer prompt without an error, which here means
 * losing the user's figures. Higher values use more memory.
 */
export function getOllamaContextTokens() {
  const value = Number(process.env.OLLAMA_NUM_CTX);
  return Number.isInteger(value) && value >= 2048 ? value : 8192;
}

/**
 * Fact-mode model: fast, grounded answers. Defaults to a lighter model in dev
 * (llama3.2:3b) and a stronger one in prod (qwen2.5:7b).
 */
export function getOllamaModelFact(): string {
  return (
    process.env.OLLAMA_MODEL_FACT ??
    (process.env.NODE_ENV === "development" ? "llama3.2:3b" : "qwen2.5:7b")
  );
}

/** Reasoning-mode model: analytical answers with a visible chain-of-thought. */
export function getOllamaModelReasoning(): string {
  return process.env.OLLAMA_MODEL_REASONING ?? "deepseek-r1:7b";
}

export function getOpenAIApiKey(): string | null {
  return process.env.OPENAI_API_KEY || null;
}

export function getOpenAIModel(): string {
  return process.env.OPENAI_MODEL ?? "gpt-5.4-nano";
}

/** Questions one person may have answered by OpenAI in a day, because each one costs money. */
export function getAssistantDailyLimit(): number {
  const limit = Number(process.env.ASSISTANT_DAILY_LIMIT || 50);
  return Number.isInteger(limit) && limit >= 0 ? limit : 50;
}

export type OpenAIReasoningEffort = "none" | "minimal" | "low" | "medium" | "high" | "xhigh";

export function getOpenAIReasoningEffort(): OpenAIReasoningEffort {
  const value = process.env.OPENAI_REASONING_EFFORT;
  if (
    value === "none" ||
    value === "minimal" ||
    value === "low" ||
    value === "medium" ||
    value === "high" ||
    value === "xhigh"
  ) {
    return value;
  }
  return "low";
}

/** The app's own address, when one is set. */
export function getAppUrl(): string | undefined {
  return process.env.APP_URL || process.env.NEXTAUTH_URL || undefined;
}

export function getBaseUrl(): string {
  const appUrl = getAppUrl();
  if (appUrl) return appUrl.replace(/\/$/, "");

  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }

  return "http://localhost:3000";
}

export function getPlaidWebhookUrl(): string {
  return process.env.PLAID_WEBHOOK_URL || `${getBaseUrl()}/api/webhooks/plaid`;
}

export function assertWebhookConfig() {
  if (process.env.NODE_ENV === "production" && process.env.PLAID_VERIFY_WEBHOOKS === "false") {
    throw new Error("PLAID_VERIFY_WEBHOOKS=false is not allowed in production.");
  }
}
