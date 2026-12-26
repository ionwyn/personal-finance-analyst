import { featureLabel, formLabel } from "@/lib/behaviour/labels";
import { FORM_STEPS } from "@/lib/telemetry/contract/events";
import { normalizePath } from "@/lib/telemetry/contract/paths";
import { type FunnelStep, MAX_FUNNEL_STEPS } from "@/lib/telemetry/contract/queries";
import { FEATURES, FORMS, isFeature, isForm } from "@/lib/telemetry/contract/registry";

// ─── Funnels in an address ──────────────────────────────────────────────────
// A step is written "page:/app/budgets", "use:goal.new" or "form:goal.started".
// Anything else in the address is ignored.

export type Preset = { id: string; label: string; steps: string[] };

export const FUNNEL_PRESETS: Preset[] = [
  {
    id: "goal",
    label: "Start a savings goal",
    steps: ["page:/app/budgets", "use:goal.new", "form:goal.started", "form:goal.submitted"],
  },
  {
    id: "budget",
    label: "Add a category cap",
    steps: ["page:/app/budgets", "use:budget.add", "form:budget.submitted"],
  },
  {
    id: "bank",
    label: "Connect a bank",
    steps: ["page:/app", "page:/app/accounts", "use:account.link"],
  },
  {
    id: "debt",
    label: "Add a debt",
    steps: ["page:/app/plan", "use:debt.new", "form:debt.submitted"],
  },
];

const split = (code: string) => {
  const at = code.indexOf(":");
  return [code.slice(0, at), code.slice(at + 1)] as const;
};

const isFormStep = (step: string | undefined) => FORM_STEPS.some((known) => known === step);

/** Null when the code isn't one we know. */
export function parseStep(code: string): (Pick<FunnelStep, "name"> & Partial<FunnelStep>) | null {
  const [kind, value] = split(code);
  if (kind === "page" && value.startsWith("/") && normalizePath(value) === value) {
    return { name: "page_view", path: value };
  }
  if (kind === "use" && isFeature(value)) return { name: "feature_used", target: value };
  if (kind === "form") {
    const [form, step] = value.split(".");
    if (isForm(form) && isFormStep(step)) return { name: "form_step", target: form, detail: step };
  }
  return null;
}

const STEP_WORDS: Record<string, string> = {
  started: "start filling in",
  submitted: "save",
  abandoned: "leave without saving",
};

export function stepLabel(code: string) {
  const [kind, value] = split(code);
  if (kind === "page") return `Open ${value}`;
  if (kind === "use") return featureLabel(value);
  const [form, step] = value.split(".");
  return `${formLabel(form)}: ${STEP_WORDS[step] ?? step}`;
}

/** The steps in the address, or the first preset's when they make no sense. */
export function readSteps(param: string | string[] | undefined): string[] {
  const codes = (Array.isArray(param) ? param : (param?.split("~") ?? [])).filter(parseStep);
  return codes.length >= 2 ? codes.slice(0, MAX_FUNNEL_STEPS) : FUNNEL_PRESETS[0].steps;
}

export const writeSteps = (codes: string[]) => codes.join("~");

/** Everything that can be picked as a step, besides pages. */
export const STEP_CHOICES = [
  ...Object.keys(FEATURES).map((id) => `use:${id}`),
  ...Object.keys(FORMS).flatMap((id) => FORM_STEPS.map((step) => `form:${id}.${step}`)),
];
