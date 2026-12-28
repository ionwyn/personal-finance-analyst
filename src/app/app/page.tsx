import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { ExperimentSeen } from "@/components/telemetry/experiments";
import { DashboardView } from "@/components/features/dashboard/dashboard-view";
import { ToolTip } from "@/components/features/dashboard/tool-tip";
import { ForYou, ForYouFallback } from "@/components/features/insights/for-you";
import { SetupGuide } from "@/components/features/setup/setup-guide";
import { getDashboardData, getDashboardParts } from "@/lib/analytics";
import { getValafiApiKey } from "@/lib/env";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { getSessionTenant } from "@/lib/session";
import { landingPath } from "@/lib/settings/landing";
import { getSetup } from "@/lib/setup/getSetup";
import { getTip } from "@/lib/telemetry/tips";
import { inVisitorZone } from "@/lib/visitor-zone";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Dashboard" };

/** Loaded with the dashboard rather than after it, so that nothing jumps when it appears. */
async function findTip(userId: string) {
  return getTip(userId).catch((error: unknown) => {
    // A nice-to-have: log it and leave the dashboard alone.
    logger.error({ err: error }, "no tip");
    return null;
  });
}

export default async function AppPage({
  searchParams,
}: {
  searchParams: Promise<{ home?: string }>;
}) {
  const { session, tenantId, tenantSlug, isDemo } = await getSessionTenant();

  // Honor the user's default landing page (Settings → Display). `?home=1`
  // (the sidebar Dashboard link) bypasses it so the dashboard stays reachable.
  const sp = await searchParams;
  if (!isDemo && session?.user?.id && sp.home !== "1") {
    const settings = await prisma.userSettings.findFirst({
      where: { tenant: { slug: tenantSlug } },
      select: { defaultLanding: true },
    });
    const target = landingPath(settings?.defaultLanding);
    if (target) redirect(target);
  }

  // The same load twice: in pieces for the panels, and whole for the offline copy.
  const all = inVisitorZone(() => getDashboardData(tenantSlug));
  // If it fails, the panels say so. This only keeps the failure from counting as unnoticed.
  all.catch(() => undefined);
  const [parts, tip, setup] = await Promise.all([
    inVisitorZone(() => getDashboardParts(tenantSlug)),
    !isDemo && session?.user?.id ? findTip(session.user.id) : null,
    !isDemo && tenantId ? inVisitorZone(() => getSetup(tenantId)) : null,
  ]);

  return (
    <>
      <ExperimentSeen id="same-twice" />
      <DashboardView
        parts={parts}
        all={all}
        mode={isDemo ? "demo" : "private"}
        hasSupplyChain={!isDemo && getValafiApiKey() !== null}
        setup={setup ? <SetupGuide setup={setup} /> : null}
        feed={
          tenantId ? (
            <>
              {tip && !setup ? <ToolTip tool={tip} /> : null}
              <Suspense fallback={<ForYouFallback />}>
                <ForYou tenantId={tenantId} canDismiss={!isDemo} />
              </Suspense>
            </>
          ) : null
        }
      />
    </>
  );
}
