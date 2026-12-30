export function formatCurrency(value: number, currency = "USD") {
  return (
    new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 2 })
      // No sign on what rounds to zero.
      .format(Math.abs(value) < 0.005 ? 0 : value)
      // The minus sign the rest of the app uses, not a hyphen.
      .replace("-", "−")
  );
}

/** "1 bank", "3 banks". */
export function plural(count: number, noun: string) {
  return `${count.toLocaleString("en-US")} ${noun}${count === 1 ? "" : "s"}`;
}

export function formatDate(value?: Date | string | null) {
  if (!value) return "Never";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(value));
}

export function formatRelativeTime(value?: Date | string | null) {
  if (!value) return "never";
  const ms = Date.now() - new Date(value).getTime();
  if (ms < 0) return "just now";
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function formatMoney(
  value: number,
  opts: { sign?: boolean; ccy?: boolean; digits?: number } = {}
) {
  const { sign = false, ccy = true, digits = 2 } = opts;
  const str = Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  // Less than half a cent shows as 0.00, which is neither up nor down.
  const isZero = !/[1-9]/.test(str);
  const prefix = isZero ? "" : value < 0 ? "−" : sign ? "+" : "";
  return `${prefix}${ccy ? "$" : ""}${str}`;
}

/** Money as the bank gave it, in a currency that isn't the app's own: "US$1,250.00". */
export function formatForeign(value: number, currency: string) {
  try {
    return new Intl.NumberFormat("en-CA", { style: "currency", currency }).format(value);
  } catch {
    // Not a currency code, for example the name of a cryptocurrency.
    return `${value.toLocaleString("en-CA")} ${currency}`;
  }
}

export function formatPercent(value: number, opts: { sign?: boolean; digits?: number } = {}) {
  const { sign = true, digits = 2 } = opts;
  const prefix = sign ? (value >= 0 ? "+" : "−") : value < 0 ? "−" : "";
  return `${prefix}${Math.abs(value).toFixed(digits)}%`;
}

/** For the side of a chart: "$250", "$2.5k", "−$10k", "$1.2M". */
export function formatAxisMoney(value: number) {
  const size = Math.abs(value);
  const [unit, letter] = size >= 999_500 ? [1_000_000, "M"] : size >= 1000 ? [1000, "k"] : [1, ""];
  const decimals = letter ? 1 : size < 10 ? 2 : 0;
  const shown = (size / unit).toLocaleString("en-US", { maximumFractionDigits: decimals });
  return `${value < 0 && Number(shown) !== 0 ? "−" : ""}$${shown}${letter}`;
}

export function formatCompactMoney(value: number) {
  const abs = Math.abs(value);
  const sign = value < 0 ? "−" : "";
  if (abs >= 1000) return `${sign}$${(abs / 1000).toFixed(1)}k`;
  return `${sign}$${abs.toFixed(0)}`;
}

// Days are stored as midnight UTC, which is still the day before in Canada. So both of these
// read them in UTC, wherever they run.
export function formatMonthDay(value: Date | string) {
  return new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function formatYearMonth(value: Date | string) {
  return new Date(value).toISOString().slice(0, 7);
}

export function formatUtcDate(value?: Date | string | null) {
  if (!value) return "Never";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(value));
}

export const formatPlaidDate = formatUtcDate;

export function formatDateTime(value?: Date | string | null) {
  if (!value) return "Never";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}
