import { formatUtcDay } from "@/lib/app-day";
import { fromISODate } from "@/lib/calendar/dates";

export const dayLabel = (day: string) =>
  formatUtcDay(fromISODate(day), { month: "short", day: "numeric", year: "numeric" });
