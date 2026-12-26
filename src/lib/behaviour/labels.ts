import {
  FEATURES,
  FORMS,
  isFeature,
  isForm,
  isWidget,
  WIDGETS,
} from "@/lib/telemetry/contract/registry";

/** Things with an event of their own, which the platform lists next to the labelled buttons. */
export const OWN_EVENTS: Record<string, string> = {
  "assistant.ask": "Ask the assistant",
  "data.export": "Download an export",
  "insight.open": "Open a “For you” tip",
  "palette.open": "Open search and commands",
  "plan.debt": "Change the debt plan",
  "plan.forecast": "Change the forecast",
  "plan.future": "Change the long-term plan",
};

export const ALL_FEATURES: Record<string, string> = { ...FEATURES, ...OWN_EVENTS };

export const featureLabel = (id: string) => (isFeature(id) ? FEATURES[id] : (OWN_EVENTS[id] ?? id));
export const widgetLabel = (id: string) => (isWidget(id) ? WIDGETS[id] : id);
export const formLabel = (id: string) => (isForm(id) ? FORMS[id] : id);
