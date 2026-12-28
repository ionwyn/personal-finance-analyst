import { formatMoney } from "@/lib/format";

export function BigNumber({
  value,
  signed = false,
  currency = "$",
}: {
  value: number;
  signed?: boolean;
  currency?: string;
}) {
  const text = formatMoney(value, { sign: signed, ccy: false });
  const sign = /^[+−]/.test(text) ? text[0] : "";
  const [whole, cents] = text.slice(sign.length).split(".");
  return (
    <span className="kpi-value">
      {sign}
      <span className="ccy">{currency}</span>
      {whole}
      <span className="frac">.{cents}</span>
    </span>
  );
}
