// ─── Usage events ───────────────────────────────────────────────────────────
// The complete list of things the app may record about how it is used. The
// server rejects anything not described here, so adding an event means editing
// this file, where it is easy to review. Rule: kinds, counts and timings only.

export const WEB_VITALS = ["LCP", "INP", "CLS", "FCP", "TTFB"] as const;
export type WebVitalName = (typeof WEB_VITALS)[number];

export type UsageEventProps = {
  page_view: Record<string, never>;
  web_vital: { metric: WebVitalName; value: number };
  palette_opened: Record<string, never>;
  assistant_asked: { mode: "fact" | "reasoning"; model: "local" | "openai" };
  assistant_rated: {
    rating: "up" | "down";
    mode: "fact" | "reasoning";
    model: "local" | "openai";
  };
  insight_opened: { kind: string };
  insight_dismissed: { kind: string };
  plan_changed: { section: "forecast" | "debt" | "future" };
  export_downloaded: { dataset: string };
};

export type UsageEventName = keyof UsageEventProps;

/**
 * What each event means, in the words people read before they agree to it. Typed so
 * that a new event can't be added without telling them.
 */
export const USAGE_EVENT_INFO: Record<UsageEventName, string> = {
  page_view: "Which kind of page you open, such as Planning. Never which holding or search.",
  web_vital: "How quickly pages load and respond.",
  palette_opened: "That you opened search and commands. Never what you typed.",
  assistant_asked: "That you asked the assistant, and which model answered. Never the question.",
  assistant_rated: "Whether you marked an answer as helpful.",
  insight_opened: "Which kind of dashboard tip you open, such as “low balance”.",
  insight_dismissed: "Which kind of dashboard tip you hide.",
  plan_changed: "Which Planning tab you change. Never the figures.",
  export_downloaded: "Which kind of export you download.",
};

/**
 * Raise this when the app starts to record something new, or to share it with someone
 * new. Everyone who agreed to an earlier version is then asked again, and nothing is
 * recorded for them until they answer.
 */
export const POLICY_VERSION = 1;

export const USAGE_RETENTION_DAYS = 180;
