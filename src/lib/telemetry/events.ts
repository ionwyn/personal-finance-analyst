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

export const USAGE_RETENTION_DAYS = 180;
