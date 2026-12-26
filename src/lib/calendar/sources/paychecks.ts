// ─── Source: paycheck arrivals (Personal Finance) ──────────────────────────
// From the paydays in Settings. No outside calls.

import { fromISODate, toISODate } from "@/lib/calendar/dates";
import type { CalendarEvent, CalendarSource } from "@/lib/calendar/types";
import { hasPayday, paydaysBetween, payRuleFrom } from "@/lib/cycles/pay-rule";
import { prisma } from "@/lib/prisma";

export const paychecksSource: CalendarSource = {
  id: "paychecks",
  category: "personal-finance",
  label: "Paychecks",

  async getEvents({ tenantId, range }): Promise<CalendarEvent[]> {
    const settings = await prisma.userSettings.findUnique({ where: { tenantId } });
    if (!hasPayday(settings)) return [];

    const paydays = paydaysBetween(
      payRuleFrom(settings),
      fromISODate(range.start),
      fromISODate(range.end)
    );
    return paydays.map(toISODate).map((date) => ({
      id: `paycheck:${date}`,
      date,
      category: "personal-finance",
      type: "paycheck",
      title: "Payday",
      confidence: "confirmed",
      isPast: false,
      source: "Pay cycle",
    }));
  },

  async listItems() {
    return [{ key: "paycheck", label: "Paychecks" }];
  },
};
