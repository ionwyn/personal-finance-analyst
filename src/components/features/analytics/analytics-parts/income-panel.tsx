import { formatMoney } from "@/lib/format";
import { OnScroll } from "@/components/shared/on-scroll";
import type { IncomeStats } from "@/lib/investments/analytics-loader";

import { IncomeChartDynamic } from "./income-panel-dynamic";

// ─── Investment income — received (synced) + forward estimate ──────────────

export function IncomePanel({ income }: { income: IncomeStats }) {
  const data = income.months.map((m) => ({
    label: new Date(m.month + "-15T12:00:00Z").toLocaleDateString("en-US", {
      timeZone: "UTC",
      month: "short",
    }),
    amount: m.amountCad,
  }));

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="panel-title">Investment income</div>
        <div className="panel-meta">Dividends &amp; distributions · in CAD</div>
      </div>
      <div className="panel-body">
        <div className="pos-divs-stats">
          <div>
            <span className="lbl">Gross income · TTM</span>
            <span className="val">{formatMoney(income.ttmGrossIncomeCad, { digits: 0 })}</span>
          </div>
          <div>
            <span className="lbl">Withholding tax</span>
            <span className="val">{formatMoney(income.withholdingTaxCad)}</span>
          </div>
          <div>
            <span className="lbl">Payments</span>
            <span className="val">{income.paymentCount}</span>
          </div>
          {income.forwardEstCad != null && (
            <div className="mine">
              <span className="lbl">Fwd est. / yr</span>
              <span className="val">
                {formatMoney(income.forwardEstCad, { digits: 0 })}{" "}
                <em>yields cover {income.forwardCoveragePct.toFixed(0)}% of MV</em>
              </span>
            </div>
          )}
        </div>
        <OnScroll height={120}>
          <IncomeChartDynamic data={data} />
        </OnScroll>
      </div>
    </div>
  );
}
