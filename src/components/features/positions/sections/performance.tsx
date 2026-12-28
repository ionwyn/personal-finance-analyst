import type { ReturnPeriod } from "@/lib/market-data";
import { plural } from "@/lib/format";
import type { PositionDetail } from "@/lib/investments/types";

import { money, pct, signMoney } from "../format";
import { ReturnPeriods } from "../position-market";

export function Performance({ p, periods }: { p: PositionDetail; periods: ReturnPeriod[] | null }) {
  const perf = p.performance;
  const cells = [
    {
      lbl: "Open P&L",
      v: perf.openPlCad,
      sub: perf.openPlPct == null ? "cost basis n/a" : pct(perf.openPlPct) + " on cost",
      note: `mkt ${money(p.mvCad)}${p.costCad == null ? "" : " · cost " + money(p.costCad)}`,
      tone: (perf.openPlCad ?? 0) >= 0 ? "pos" : "neg",
    },
    {
      lbl: "Realized P&L",
      v: perf.realizedCad,
      sub: perf.saleCount === 0 ? "nothing sold" : `from ${plural(perf.saleCount, "sale")}`,
      note:
        perf.realizedCad == null
          ? "history doesn’t show what these shares cost"
          : perf.saleCount === 0
            ? "no sales in your synced history"
            : "against average cost",
      tone: !perf.realizedCad ? "neutral" : perf.realizedCad > 0 ? "pos" : "neg",
    },
    {
      lbl: "Dividends",
      v: perf.dividendsCad,
      sub: perf.dividendsCad > 0 ? "received · CAD" : "none recorded",
      note:
        perf.dividendCount > 0 ? plural(perf.dividendCount, "payment") : "no distributions synced",
      tone: "neutral",
    },
    {
      lbl: "Fees & FX drag",
      v: -perf.feesCad,
      sub: "commissions + fees",
      note: perf.feesCad > 0 ? "from synced activity" : "none recorded",
      tone: perf.feesCad > 0 ? "neg" : "neutral",
    },
    {
      lbl: "Total return",
      v: perf.totalReturnCad,
      sub: perf.totalReturnPct == null ? "cost basis n/a" : pct(perf.totalReturnPct) + " all-in",
      note:
        perf.realizedCad == null
          ? "open + dividends − fees, sold shares not included"
          : "open + realized + dividends − fees",
      tone: (perf.totalReturnCad ?? 0) >= 0 ? "pos" : "neg",
      strong: true,
    },
  ];
  return (
    <div className="pos-perf-grid">
      <div className="pos-perf-cells">
        {cells.map((c, i) => (
          <div key={i} className={"pos-perf-cell " + (c.strong ? "strong " : "") + c.tone}>
            <div className="lbl">{c.lbl}</div>
            <div className="val">{c.v == null ? "—" : signMoney(c.v)}</div>
            <div className="sub">{c.sub}</div>
            <div className="note">{c.note}</div>
          </div>
        ))}
      </div>
      <ReturnPeriods mvCad={p.mvCad} periods={periods} />
    </div>
  );
}
