"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { UsageTracker } from "@/components/telemetry/usage-tracker";
import { VercelInsights } from "@/components/telemetry/vercel-insights";
import { requestApi } from "@/lib/client-api";
import type { Assignments } from "@/lib/experiments/experiments";
import { setTrackingEnabled } from "@/lib/telemetry/client";
import type { Consent, ConsentSource } from "@/lib/telemetry/consent";
import type { UsageRecipients } from "@/lib/telemetry/usage";

type Telemetry = Consent & {
  recipients: UsageRecipients;
  /** Which version of each running experiment this person gets. See `useExperiment`. */
  assignments: Assignments;
  /** Saves the person's choice. Throws when it couldn't be saved. */
  decide: (enabled: boolean, source: ConsentSource) => Promise<void>;
};

const TelemetryContext = createContext<Telemetry | null>(null);

const CHANNEL = "telemetry-consent";

/**
 * The one switch for everything that records usage. Nothing that collects or sends
 * is mounted, and no analytics script is loaded, unless the person has said yes.
 */
export function TelemetryProvider({
  initial,
  recipients,
  assignments,
  children,
}: {
  initial: Consent;
  recipients: UsageRecipients;
  assignments: Assignments;
  children: ReactNode;
}) {
  const [consent, setConsent] = useState(initial);

  // Other open tabs follow at once instead of carrying on until they reload.
  useEffect(() => {
    const channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = ({ data }: MessageEvent<boolean>) => {
      if (!data) setTrackingEnabled(false);
      setConsent({ enabled: data, invite: false });
    };
    return () => channel.close();
  }, []);

  const decide = useCallback(async (enabled: boolean, source: ConsentSource) => {
    await requestApi("/api/telemetry/consent", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled, source }),
    });
    // Before the state changes, so that what's waiting to be sent is dropped.
    if (!enabled) setTrackingEnabled(false);
    setConsent({ enabled, invite: false });
    const channel = new BroadcastChannel(CHANNEL);
    channel.postMessage(enabled);
    channel.close();
  }, []);

  const value = useMemo(
    () => ({ ...consent, recipients, assignments, decide }),
    [consent, recipients, assignments, decide]
  );

  return (
    <TelemetryContext value={value}>
      {consent.enabled ? (
        <>
          <UsageTracker />
          {recipients.vercel ? <VercelInsights /> : null}
        </>
      ) : null}
      {children}
    </TelemetryContext>
  );
}

export function useTelemetry(): Telemetry {
  const value = useContext(TelemetryContext);
  if (!value) throw new Error("useTelemetry needs a TelemetryProvider above it");
  return value;
}

/** Where the records go, in one sentence. */
export function describeRecipients({ vercel, postHog }: UsageRecipients): string {
  const others = [
    vercel ? "Vercel, which hosts the app," : null,
    postHog ? "PostHog, an analytics service," : null,
  ].filter(Boolean);
  return others.length === 0
    ? "It stays in this app’s own databases."
    : `It’s kept in this app’s own databases. ${others.join(" and ")} also ${
        others.length === 1 ? "receives" : "receive"
      } usage data, without your name or email.`;
}
