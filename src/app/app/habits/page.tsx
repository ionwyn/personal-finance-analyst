import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { HabitsView } from "@/components/features/habits/habits-view";
import { getHabits } from "@/lib/habits/store";
import { getSessionTenant } from "@/lib/session";
import { inVisitorZone } from "@/lib/visitor-zone";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Habits" };

export default async function HabitsPage() {
  const { session, isDemo, tenantId } = await getSessionTenant();
  // The demo has no people, only a workspace.
  const userId = session?.user?.id;
  if (isDemo || !tenantId || !userId) notFound();

  return <HabitsView habits={await inVisitorZone(() => getHabits(userId, tenantId))} />;
}
