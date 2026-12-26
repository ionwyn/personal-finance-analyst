import type { ExperimentId, Variant } from "./experiments";
import type { FeatureId, FormId, WidgetId } from "./registry";

// ─── Usage events ───────────────────────────────────────────────────────────
// The complete list of things the app may record about how it is used. The
// server rejects anything not described here, so adding an event means editing
// this folder, where it is easy to review. Rule: kinds, counts and timings only.
//
// The browser, the app and the event platform in services/telemetry all read this
// folder, so it imports nothing but zod and its own files.

export const WEB_VITALS = ["LCP", "INP", "CLS", "FCP", "TTFB"] as const;
export type WebVitalName = (typeof WEB_VITALS)[number];

export const FORM_STEPS = ["started", "submitted", "abandoned"] as const;
export type FormStep = (typeof FORM_STEPS)[number];

/** What kind of thing was clicked. Never its label. */
export const CLICK_TARGETS = ["button", "link", "chart", "other"] as const;
export type ClickTarget = (typeof CLICK_TARGETS)[number];

/** `script`: something broke in the page. `server`: a request failed on our side. */
export const ERROR_KINDS = ["script", "server"] as const;
export type ErrorKind = (typeof ERROR_KINDS)[number];

export const SCROLL_DEPTHS = [0, 25, 50, 75, 100] as const;
export type ScrollDepth = (typeof SCROLL_DEPTHS)[number];

export const DEVICES = ["phone", "tablet", "desktop"] as const;
export type Device = (typeof DEVICES)[number];

export type UsageEventProps = {
  page_view: Record<string, never>;
  page_left: { seconds: number; scroll: ScrollDepth };
  web_vital: { metric: WebVitalName; value: number };
  feature_used: { feature: FeatureId };
  widget_seen: { widget: WidgetId };
  form_step: { form: FormId; step: FormStep };
  rage_click: { on: ClickTarget };
  dead_click: { on: ClickTarget };
  error_seen: { kind: ErrorKind };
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
  experiment_seen: { experiment: ExperimentId; variant: Variant; run: number };
};

export type UsageEventName = keyof UsageEventProps;

/**
 * What each event means, in the words people read before they agree to it. Typed so
 * that a new event can't be added without telling them.
 */
export const USAGE_EVENT_INFO: Record<UsageEventName, string> = {
  page_view: "Which kind of page you open, such as Planning. Never which holding or search.",
  page_left: "How long you actively use a page, and roughly how far down you scroll.",
  web_vital: "How quickly pages load and respond.",
  feature_used: "Which buttons and tools you use, such as “Add a category cap”.",
  widget_seen: "Which panels were on screen, such as “Net worth”. Never the figures in them.",
  form_step: "Whether you start, finish or leave a form. Never what you enter.",
  rage_click: "When you click the same spot again and again and nothing happens.",
  dead_click: "When you click something and nothing happens.",
  error_seen: "That something went wrong on a page. Never the error's text.",
  palette_opened: "That you opened search and commands. Never what you typed.",
  assistant_asked: "That you asked the assistant, and which model answered. Never the question.",
  assistant_rated: "Whether you marked an answer as helpful.",
  insight_opened: "Which kind of dashboard tip you open, such as “low balance”.",
  insight_dismissed: "Which kind of dashboard tip you hide.",
  plan_changed: "Which Planning tab you change. Never the figures.",
  export_downloaded: "Which kind of export you download.",
  experiment_seen: "Which version you saw, when the app is trying two versions of something.",
};

/**
 * Raise this when the app starts to record something new, or to share it with someone
 * new. Everyone who agreed to an earlier version is then asked again, and nothing is
 * recorded for them until they answer. A new entry in registry.ts doesn't need it:
 * people have already agreed to "which buttons and tools you use".
 *
 * 1: page views, page speed and a few actions.
 * 2: time on page, scrolling, panels, forms, frustrated clicks, errors, kind of device.
 * 3: trying two versions of something, and suggesting features based on what someone used.
 */
export const POLICY_VERSION = 3;

/** The shape of an event. Goes up when the shape changes, whatever people agreed to. */
export const EVENT_VERSION = 2;

export const DAY_MS = 24 * 60 * 60 * 1000;

export const USAGE_RETENTION_DAYS = 180;

/** Quiet for this long, and the next thing a person does starts a new session. */
export const SESSION_IDLE_MS = 30 * 60 * 1000;

export const MAX_BATCH = 50;
