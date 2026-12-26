"use client";

import { useEffect } from "react";

import { useTelemetry } from "@/components/telemetry/telemetry-provider";
import { track } from "@/lib/telemetry/client";
import type { ExperimentId, Variant } from "@/lib/telemetry/contract/experiments";

/** What this page load has already noted, so that opening a form ten times counts once. */
const noted = new Set<string>();

/**
 * Which version to show. Call it in the component that differs, and render that only
 * when it's really on screen: whoever never got there has nothing to do with the
 * outcome, and counting them would hide it.
 */
export function useExperiment(experiment: ExperimentId): Variant {
  const { enabled, assignments } = useTelemetry();
  const { variant = "usual", run = null } = assignments[experiment] ?? {};
  // Someone who turns tracking off leaves the experiment. A version for everyone stays.
  const takesPart = enabled && run !== null;

  useEffect(() => {
    const key = `${experiment}:${run}`;
    if (!takesPart || noted.has(key)) return;
    // Waits for the tracker, which starts in an effect of its own.
    const timer = setTimeout(() => {
      noted.add(key);
      track("experiment_seen", { experiment, variant, run });
    });
    return () => clearTimeout(timer);
  }, [experiment, variant, run, takesPart]);

  return takesPart || run === null ? variant : "usual";
}

/** For an experiment in which both versions look the same. */
export function ExperimentSeen({ id }: { id: ExperimentId }) {
  useExperiment(id);
  return null;
}
