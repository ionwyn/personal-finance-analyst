import { z } from "zod";

import {
  CLICK_TARGETS,
  DEVICES,
  ERROR_KINDS,
  EVENT_VERSION,
  FORM_STEPS,
  MAX_BATCH,
  SCROLL_DEPTHS,
  type UsageEventName,
  WEB_VITALS,
} from "./events";
import { EXPERIMENT_IDS, VARIANTS } from "./experiments";
import { normalizePath } from "./paths";
import { type FeatureId, FEATURES, type FormId, FORMS, type WidgetId, WIDGETS } from "./registry";

const mode = z.enum(["fact", "reasoning"]);
const model = z.enum(["local", "openai"]);
/** A short machine name such as "low_balance". Free text doesn't fit. */
const kind = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/);

const idsOf = <T extends string>(registry: Record<T, string>) =>
  z.enum(Object.keys(registry) as [T, ...T[]]);

const PROPS: Record<UsageEventName, z.ZodType> = {
  page_view: z.strictObject({}),
  page_left: z.strictObject({
    seconds: z.int().min(0).max(86_400),
    scroll: z.literal([...SCROLL_DEPTHS]),
  }),
  web_vital: z.strictObject({ metric: z.enum(WEB_VITALS), value: z.number().min(0).max(600_000) }),
  feature_used: z.strictObject({ feature: idsOf<FeatureId>(FEATURES) }),
  widget_seen: z.strictObject({ widget: idsOf<WidgetId>(WIDGETS) }),
  form_step: z.strictObject({ form: idsOf<FormId>(FORMS), step: z.enum(FORM_STEPS) }),
  rage_click: z.strictObject({ on: z.enum(CLICK_TARGETS) }),
  dead_click: z.strictObject({ on: z.enum(CLICK_TARGETS) }),
  error_seen: z.strictObject({ kind: z.enum(ERROR_KINDS) }),
  palette_opened: z.strictObject({}),
  assistant_asked: z.strictObject({ mode, model }),
  assistant_rated: z.strictObject({ rating: z.enum(["up", "down"]), mode, model }),
  insight_opened: z.strictObject({ kind }),
  insight_dismissed: z.strictObject({ kind }),
  plan_changed: z.strictObject({ section: z.enum(["forecast", "debt", "future"]) }),
  export_downloaded: z.strictObject({ dataset: kind }),
  experiment_seen: z.strictObject({
    experiment: z.enum(EXPERIMENT_IDS),
    variant: z.enum(VARIANTS),
    run: z.int().min(1).max(100_000),
  }),
};

/** One event as the browser sends it. */
export const browserEventSchema = z
  .strictObject({
    /** Made in the browser, so that sending an event twice still stores it once. */
    id: z.uuid(),
    /** Counts up within a session, which puts events in order when clocks disagree. */
    seq: z.int().min(0).max(1_000_000),
    /** Browser clock, in milliseconds. */
    at: z.int().positive(),
    session: z.uuid(),
    name: z.enum(Object.keys(PROPS) as [UsageEventName, ...UsageEventName[]]),
    path: z.string().max(200),
    props: z.record(z.string(), z.union([z.string(), z.number()])),
  })
  .refine((event) => PROPS[event.name].safeParse(event.props).success, "Unexpected props");

export type BrowserEvent = z.infer<typeof browserEventSchema>;

/** Events are checked one by one, so that a bad one doesn't take the rest with it. */
export const browserBatchSchema = z.object({
  v: z.literal(EVENT_VERSION),
  device: z.enum(DEVICES),
  /** Browser clock when this batch was sent. Shows how far that clock is out. */
  sentAt: z.int().positive(),
  events: z.array(z.unknown()).min(1).max(MAX_BATCH),
});

export type BrowserBatch = z.infer<typeof browserBatchSchema>;

/** One event as the app passes it to the event platform. `actor` is the random id. */
export const platformEventSchema = z
  .strictObject({
    id: z.uuid(),
    v: z.literal(EVENT_VERSION),
    actor: z.uuid(),
    session: z.string().regex(/^[0-9a-f]{32}$/),
    seq: z.int().min(0).max(1_000_000),
    /** When it happened, in milliseconds. */
    at: z.int().positive(),
    device: z.enum(DEVICES),
    name: z.enum(Object.keys(PROPS) as [UsageEventName, ...UsageEventName[]]),
    path: z.string().refine((path) => path === normalizePath(path), "Not a route shape"),
    props: z.record(z.string(), z.union([z.string(), z.number()])),
  })
  .refine((event) => PROPS[event.name].safeParse(event.props).success, "Unexpected props");

export type PlatformEvent = z.infer<typeof platformEventSchema>;

export const MAX_PLATFORM_BATCH = 1_000;

const MAX_DELAY_MS = 24 * 60 * 60 * 1000;

/**
 * When an event really happened, by the server's clock. A browser's clock can be
 * hours out, but the time between two readings of it is still right.
 */
export function occurredAt(event: { at: number }, sentAt: number, receivedAt: number) {
  const delay = Math.min(Math.max(sentAt - event.at, 0), MAX_DELAY_MS);
  return new Date(receivedAt - delay);
}
