import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { HabitRecorder } from "@/components/features/habits/habit-recorder";
import { SessionAppShell } from "@/components/layout/session-app-shell";
import { TimeZoneSync } from "@/components/time-zone-sync";
import { TelemetryProvider } from "@/components/telemetry/telemetry-provider";
import { UsageInvitation } from "@/components/telemetry/usage-invitation";
import { appTimeZone, appToday } from "@/lib/app-day";
import { toISODate } from "@/lib/calendar/dates";
import { getDeploymentMode } from "@/lib/env";
import { areHabitsOn } from "@/lib/habits/store";
import { noteTimeZone } from "@/lib/notifications/devices";
import { getSessionTenant } from "@/lib/session";
import { isSettingUp } from "@/lib/setup/getSetup";
import { getSyncTargets } from "@/lib/sync/health";
import { getAssignments } from "@/lib/experiments/experiments";
import { getConsent } from "@/lib/telemetry/consent";
import { getUsageRecipients } from "@/lib/telemetry/usage";
import { inVisitorZone } from "@/lib/visitor-zone";

// The shell (sidebar + topbar) lives here so it stays mounted across navigation
// within /app — only the page content swaps, letting each route's `loading.tsx`
// stream a skeleton into the content area while the slow query resolves.
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { session, isDemo, tenantId } = await getSessionTenant();

  // On the private deployment, never render the app (or fall back to demo data)
  // for an anonymous visitor — send them to sign in. The demo deployment serves
  // the demo tenant to everyone, so it skips this gate.
  if (getDeploymentMode() === "private" && !session?.user) {
    redirect("/signin");
  }

  const { zone, day } = await inVisitorZone(() => ({
    zone: appTimeZone(),
    day: toISODate(appToday()),
  }));

  // The demo offers neither "Sync all" nor usage tracking: nobody there can agree to it.
  const userId = session?.user?.id;
  const [syncTargets, consent, assignments, habitsOn, settingUp] =
    !isDemo && tenantId && userId
      ? await Promise.all([
          getSyncTargets(tenantId),
          getConsent(userId),
          getAssignments(userId),
          areHabitsOn(userId),
          isSettingUp(tenantId),
          zone ? noteTimeZone(userId, zone) : null,
        ])
      : [undefined, { enabled: false, invite: false }, {}, false, false];

  return (
    <SessionAppShell session={session} isDemo={isDemo} syncTargets={syncTargets}>
      <TimeZoneSync zone={zone} day={day} />
      {/* Apart from usage tracking on purpose: this is for the person, not for us. */}
      {habitsOn ? <HabitRecorder /> : null}
      <TelemetryProvider
        // One question at a time: this one waits until the setup guide is out of the way.
        initial={{ ...consent, invite: consent.invite && !settingUp }}
        recipients={getUsageRecipients()}
        assignments={assignments}
      >
        <UsageInvitation />
        {children}
      </TelemetryProvider>
    </SessionAppShell>
  );
}
