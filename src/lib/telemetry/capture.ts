import { ACTIVITY_EVENTS, createActiveTimer } from "@/lib/active-timer";
import { flushOnLeave, track } from "@/lib/telemetry/client";
import type { ClickTarget, ScrollDepth } from "@/lib/telemetry/contract/events";
import { type FormId, isFeature, isForm, isWidget } from "@/lib/telemetry/contract/registry";
import { createClickJudge, scrollDepth } from "@/lib/telemetry/signals";

// ─── Watching the page ──────────────────────────────────────────────────────
// Reads labels (`data-track`, `data-widget`, `data-form`), counts and timings.
// Never text, values, addresses or keys. Runs only while the person has agreed.

const WIDGET_SEEN_AFTER_MS = 1_000;
const MAX_ERRORS_PER_PAGE = 5;

const startedForms = new Set<FormId>();

/** Call when a form with a `data-form` label has been saved. */
export function formSubmitted(form: FormId) {
  if (startedForms.delete(form)) track("form_step", { form, step: "submitted" });
}

function leaveForms(pathname: string) {
  for (const form of startedForms) track("form_step", { form, step: "abandoned" }, pathname);
  startedForms.clear();
}

/** States that react-aria sets while something is pressed. Not a response to it. */
const PRESS_STATES = ["data-pressed", "data-hovered", "data-focused", "data-focus-visible"];

function isResponse({ target, type, attributeName }: MutationRecord) {
  if (type === "attributes" && PRESS_STATES.includes(attributeName ?? "")) return false;
  const element = target instanceof Element ? target : target.parentElement;
  // Things that change by themselves, such as the clock.
  return !element?.closest("[data-ambient]");
}

function describeTarget(element: Element): { on: ClickTarget; promising: boolean } | null {
  // Fields get focus, which is all a click on one should do. `data-silent` marks the
  // few buttons that work without changing the page, such as a download.
  if (element.closest("input, textarea, select, label, [data-silent]")) return null;

  const link = element.closest("a");
  if (link) {
    // Nothing on this page changes when these work.
    const leaves =
      link.target === "_blank" || link.hasAttribute("download") || link.origin !== location.origin;
    return { on: "link", promising: !leaves && link.href !== location.href };
  }
  if (element.closest("button, summary, [role=button], [role=tab], [role=menuitem]")) {
    return { on: "button", promising: true };
  }
  const looksClickable = getComputedStyle(element).cursor === "pointer";
  if (element.closest(".recharts-wrapper")) return { on: "chart", promising: looksClickable };
  return { on: "other", promising: looksClickable };
}

/** Starts watching. Returns a function that stops everything. */
export function startCapture() {
  const stop = new AbortController();
  const passive = { signal: stop.signal, passive: true, capture: true } as const;

  // ── Clicks ──
  const judge = createClickJudge((signal, on) => {
    responses.disconnect();
    track(signal, { on });
  });
  const answered = () => {
    responses.disconnect();
    judge.responded();
  };
  const responses = new MutationObserver((changes) => {
    if (changes.some(isResponse)) answered();
  });

  document.addEventListener(
    "click",
    (event) => {
      if (!(event.target instanceof Element)) return;
      const feature = event.target.closest<HTMLElement>("[data-track]")?.dataset.track;
      if (isFeature(feature)) track("feature_used", { feature });

      const target = describeTarget(event.target);
      if (!target) return;
      judge.click({ x: event.clientX, y: event.clientY, ...target });
      responses.observe(document.documentElement, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
      });
    },
    passive
  );
  document.addEventListener("change", answered, passive);
  document.addEventListener(
    "selectionchange",
    () => {
      if (judge.waiting() && !document.getSelection()?.isCollapsed) answered();
    },
    passive
  );

  // ── Forms ──
  document.addEventListener(
    "input",
    (event) => {
      if (!(event.target instanceof Element)) return;
      const form = event.target.closest<HTMLElement>("[data-form]")?.dataset.form;
      if (!isForm(form) || startedForms.has(form)) return;
      startedForms.add(form);
      track("form_step", { form, step: "started" });
    },
    passive
  );

  // ── Active time and scrolling ──
  const timer = createActiveTimer();
  let depth: ScrollDepth = 0;
  let reported = false;
  const measureDepth = () => {
    const page = document.documentElement;
    const now = scrollDepth(window.scrollY + window.innerHeight, page.scrollHeight);
    if (now > depth) depth = now;
  };
  const active = () => timer.active(Date.now());
  for (const type of ACTIVITY_EVENTS) {
    window.addEventListener(type, active, passive);
  }
  window.addEventListener(
    "scroll",
    () => {
      active();
      measureDepth();
      if (judge.waiting()) answered();
    },
    passive
  );

  // ── Panels on screen ──
  const seen = new Set<string>();
  const waiting = new Map<Element, ReturnType<typeof setTimeout>>();
  const forget = (element: Element) => {
    clearTimeout(waiting.get(element));
    waiting.delete(element);
  };
  const onScreen = new IntersectionObserver(
    (entries) => {
      for (const { target, intersectionRatio, intersectionRect } of entries) {
        // Half of it, or half a screenful of something taller than the screen.
        const visible =
          intersectionRatio >= 0.5 || intersectionRect.height >= window.innerHeight / 2;
        if (!visible) forget(target);
        else if (!waiting.has(target)) {
          waiting.set(
            target,
            setTimeout(() => {
              forget(target);
              onScreen.unobserve(target);
              const widget = (target as HTMLElement).dataset.widget;
              if (!isWidget(widget) || seen.has(widget)) return;
              seen.add(widget);
              track("widget_seen", { widget });
            }, WIDGET_SEEN_AFTER_MS)
          );
        }
      }
    },
    { threshold: [0, 0.25, 0.5, 0.75] }
  );
  const findWidgets = () => {
    for (const element of document.querySelectorAll<HTMLElement>("[data-widget]")) {
      if (!seen.has(element.dataset.widget ?? "")) onScreen.observe(element);
    }
  };
  // Panels can arrive after the page does.
  let search: ReturnType<typeof setTimeout> | null = null;
  const arrivals = new MutationObserver(() => {
    search ??= setTimeout(() => {
      search = null;
      findWidgets();
    }, 500);
  });
  arrivals.observe(document.body, { childList: true, subtree: true });

  // ── Errors ──
  let errors = 0;
  const reportError = (kind: "script" | "server") => {
    if (errors++ < MAX_ERRORS_PER_PAGE) track("error_seen", { kind });
  };
  // Browser extensions run in the page too. Their errors aren't ours.
  const isOurs = (source: string | undefined) => source?.includes(location.origin) ?? false;
  window.addEventListener(
    "error",
    (event) => {
      if (isOurs(event.filename)) reportError("script");
    },
    { signal: stop.signal }
  );
  window.addEventListener(
    "unhandledrejection",
    (event) => {
      if (isOurs((event.reason as Error | undefined)?.stack)) reportError("script");
    },
    { signal: stop.signal }
  );
  const requests = new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as PerformanceResourceTiming[]) {
      const ours = entry.name.startsWith(`${location.origin}/api/`);
      if (ours && entry.responseStatus >= 500) reportError("server");
    }
  });
  requests.observe({ type: "resource" });

  // ── Pages ──
  let page: string | null = null;
  function reportTime() {
    const seconds = timer.take(Date.now());
    if (page === null || (seconds === 0 && reported)) return;
    reported = true;
    track("page_left", { seconds, scroll: depth }, page);
  }
  function closePage() {
    if (page === null) return;
    reportTime();
    leaveForms(page);
    onScreen.disconnect();
    waiting.forEach((_, element) => forget(element));
    page = null;
  }
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.visibilityState === "visible") return active();
      timer.pause(Date.now());
      reportTime();
      flushOnLeave();
    },
    { signal: stop.signal }
  );
  window.addEventListener(
    "pagehide",
    (event) => {
      // Kept by the browser, the page may come back with the form still filled in.
      if (!event.persisted && page !== null) leaveForms(page);
      reportTime();
      flushOnLeave();
    },
    { signal: stop.signal }
  );

  return {
    /** Also closes the page before it. */
    pageOpened(pathname: string) {
      closePage();
      page = pathname;
      depth = 0;
      reported = false;
      errors = 0;
      seen.clear();
      active();
      track("page_view", {}, pathname);
      requestAnimationFrame(measureDepth);
      findWidgets();
    },
    stop() {
      closePage();
      stop.abort();
      answered();
      arrivals.disconnect();
      requests.disconnect();
      if (search) clearTimeout(search);
      startedForms.clear();
    },
  };
}

export type Capture = ReturnType<typeof startCapture>;
