import { InstitutionLogo } from "@/components/shared/institution-logo";
import type { PositionDetail } from "@/lib/investments/types";

import { dash, money, pct, signMoney } from "../format";

export function Ownership({ p }: { p: PositionDetail }) {
  const yrs = p.holdLabel ?? "—";
  const upPos = (p.uplCad ?? 0) >= 0;
  return (
    <div className="panel">
      <div className="panel-body flush">
        <table className="table own-table stacks">
          <thead>
            <tr>
              <th>Account</th>
              <th className="num">Units</th>
              <th className="num">Avg cost</th>
              <th className="num">Cost CAD</th>
              <th className="num">Market CAD</th>
              <th className="num">Unreal. P&amp;L</th>
              <th className="num">% of position</th>
              <th>Held since</th>
            </tr>
          </thead>
          <tbody>
            {p.lots.map((l, i) => {
              const pos = (l.uplCad ?? 0) >= 0;
              return (
                <tr key={i}>
                  <td>
                    <div className="own-acct">
                      <InstitutionLogo
                        name={l.institution}
                        logo={l.institutionLogo}
                        bg={l.institutionLogoBg}
                        size={24}
                        radius={5}
                        className="own-logo"
                      />
                      <div>
                        <div className="own-acct-nm">
                          {l.institution} · {l.accountLabel}
                        </div>
                        <div className="own-acct-sub">{l.currency} · Self-directed</div>
                      </div>
                    </div>
                  </td>
                  <td className="num" data-label="Units">
                    {l.units.toLocaleString("en-US", { maximumFractionDigits: 3 })}
                  </td>
                  <td className="num" data-label="Avg cost" style={{ color: "var(--text-3)" }}>
                    {l.avg == null ? "—" : money(l.avg)}
                  </td>
                  <td className="num" data-label="Cost CAD" style={{ color: "var(--text-3)" }}>
                    {l.costCad == null ? "—" : money(l.costCad)}
                  </td>
                  <td className="num" data-label="Market CAD">
                    {money(l.mvCad)}
                  </td>
                  <td className={"num " + (pos ? "pl-pos" : "pl-neg")} data-label="Unreal. P&L">
                    {l.uplCad == null ? "—" : signMoney(l.uplCad)}
                    {l.uplPct == null ? null : (
                      <span
                        className={"pl-chip " + (pos ? "pos" : "neg")}
                        style={{ marginLeft: 6 }}
                      >
                        {pct(l.uplPct)}
                      </span>
                    )}
                  </td>
                  <td className="num" data-label="% of position">
                    <div className="own-pct">
                      <span>{l.weight.toFixed(1)}%</span>
                      <i className="own-pct-bar">
                        <i style={{ width: l.weight + "%" }} />
                      </i>
                    </div>
                  </td>
                  <td className="t-acct" data-label="Held since">
                    {dash(l.since)}
                  </td>
                </tr>
              );
            })}
            <tr className="own-total">
              <td>
                <strong style={{ color: "var(--text)" }}>Total · all accounts</strong>
              </td>
              <td className="num" data-label="Units">
                {p.totalUnits.toLocaleString("en-US", { maximumFractionDigits: 3 })}
              </td>
              <td className="num" data-label="Avg cost">
                {p.avgNative == null ? "—" : money(p.avgNative)}
              </td>
              <td className="num" data-label="Cost CAD">
                {p.costCad == null ? "—" : money(p.costCad)}
              </td>
              <td className="num" data-label="Market CAD">
                {money(p.mvCad)}
              </td>
              <td className={"num " + (upPos ? "pl-pos" : "pl-neg")} data-label="Unreal. P&L">
                {p.uplCad == null ? "—" : signMoney(p.uplCad)}
                {p.uplPct == null ? null : (
                  <span className={"pl-chip " + (upPos ? "pos" : "neg")} style={{ marginLeft: 6 }}>
                    {pct(p.uplPct)}
                  </span>
                )}
              </td>
              <td className="num" data-label="% of position">
                100.0%
              </td>
              <td className="t-acct" data-label="Held for">
                {yrs}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
