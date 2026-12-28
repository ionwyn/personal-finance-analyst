import type { Metadata } from "next";

import { CalendarView } from "@/components/features/calendar/calendar-view";
import { getCalendarEvents } from "@/lib/calendar/get-calendar-events";
import { getSessionTenant } from "@/lib/session";
import { inVisitorZone } from "@/lib/visitor-zone";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Calendar" };

export default async function CalendarPage() {
  const { tenantId } = await getSessionTenant();
  if (!tenantId) {
    return (
      <section className="empty-state">
        <h2>Nothing here yet</h2>
      </section>
    );
  }

  const data = await inVisitorZone(() => getCalendarEvents(tenantId));
  return <CalendarView data={data} />;
}
