import Link from "next/link";

import { closeOverdueCycles } from "@/lib/cycles/close";
import { getCycleHistory } from "@/lib/cycles/getCycleHistory";
import { formatMoney, formatUtcDate } from "@/lib/format";
import { getSessionTenant } from "@/lib/session";
import { visitorToday } from "@/lib/visitor-zone";

export const dynamic = "force-dynamic";

function toNumber(value: { toString(): string } | null | undefined): number {
  if (value == null) return 0;
  return Number(value.toString());
}

export default async function CycleHistoryPage() {
  const { tenantId } = await getSessionTenant();

  if (!tenantId) {
    return (
      <section className="empty-state">
        <h2>Nothing here yet</h2>
      </section>
    );
  }

  const now = await visitorToday();
  await closeOverdueCycles(tenantId, now);
  const rows = await getCycleHistory(tenantId, 36);

  return (
    <>
      <div className="page-header">
        <div>
          <div className="page-title">Cycle history</div>
          <div className="page-sub">
            {rows.length} {rows.length === 1 ? "CYCLE" : "CYCLES"} · MOST RECENT FIRST
          </div>
        </div>
        <div className="page-actions">
          <Link className="btn btn-sm" href={"/app/cycles" as never}>
            Current cycle
          </Link>
        </div>
      </div>

      <div className="panel">
        <div className="panel-body flush" style={{ overflow: "auto" }}>
          {rows.length === 0 ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--text-4)", fontSize: 12 }}>
              No cycles yet. Say when you were last paid in{" "}
              <Link href={"/app/settings" as never}>Settings</Link> to start.
            </div>
          ) : (
            <table className="table" style={{ width: "100%" }}>
              <thead>
                <tr>
                  <th>Cycle</th>
                  <th>Status</th>
                  <th className="num">Income</th>
                  <th className="num">Automatic savings</th>
                  <th className="num">Extra saved</th>
                  <th className="num">Spent</th>
                  <th className="num">Left at the end</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const isFuture = !row.closedAt && row.endDate > now;
                  const carry = row.carryover != null ? toNumber(row.carryover) : null;
                  return (
                    <tr key={row.id}>
                      <td>
                        {formatUtcDate(row.startDate)} – {formatUtcDate(row.endDate)}
                      </td>
                      <td style={{ fontSize: 12, color: "var(--text-3)" }}>
                        {row.closedAt
                          ? "Ended"
                          : isFuture && row.startDate > now
                            ? "Coming up"
                            : "Now"}
                      </td>
                      <td className="num mono">{formatMoney(toNumber(row.incomeReceived))}</td>
                      <td className="num mono">{formatMoney(toNumber(row.fixedSavingsPull))}</td>
                      <td className="num mono">{formatMoney(toNumber(row.sweptAmount))}</td>
                      <td className="num mono">{formatMoney(toNumber(row.spent))}</td>
                      <td
                        className="num mono"
                        style={{
                          color:
                            isFuture || carry == null
                              ? "var(--text-3)"
                              : carry >= 0
                                ? "var(--pos)"
                                : "var(--neg)",
                        }}
                      >
                        {isFuture ? (
                          "—"
                        ) : carry == null ? (
                          "N/A"
                        ) : (
                          <>
                            {carry >= 0 ? "+" : "−"}
                            {formatMoney(Math.abs(carry))}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="foot-note">
        <span>
          Left at the end: bank balance − card balance − bills not yet paid, on the last day. N/A
          means the app had no balance for that day.
        </span>
      </div>
    </>
  );
}
