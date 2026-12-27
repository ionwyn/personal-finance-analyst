import { formatForeign } from "@/lib/format";
import type { OriginalMoney } from "@/lib/fx/cad";

/** The bank's own figure in another currency, under the converted one. */
export function OriginalAmount({ money }: { money: OriginalMoney | null }) {
  if (!money) return null;
  const { value, currency, rate } = money;
  return (
    <span
      className="orig-amt"
      title={
        rate
          ? `1 ${currency} = ${rate} CAD, from the Bank of Canada`
          : `There's no exchange rate for ${currency}, so this isn't in any total`
      }
    >
      {formatForeign(Math.abs(value), currency)}
      {rate ? null : " · not counted"}
    </span>
  );
}
