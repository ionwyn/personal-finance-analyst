/** A ticker as BrokerLedgerEntry.symbolNorm has it: capitals, without a Canadian exchange. */
export function ledgerSymbol(ticker: string): string {
  const symbol = ticker
    .trim()
    .toUpperCase()
    .replace(/\.(TO|VN)$/, "");
  return symbol === "ABR.V" ? "ABR" : symbol;
}
