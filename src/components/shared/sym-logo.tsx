import { textOn } from "@/lib/investments/shared/logo";

export function SymLogo({
  symbol,
  bg,
  size = 22,
  logoId,
}: {
  symbol: string;
  bg?: string;
  size?: number;
  logoId?: string | null;
}) {
  // Two letters fit at a readable size. The whole symbol is always written next to it.
  const txt = symbol.replace(/\..*$/, "").slice(0, 2);
  const hasLogo = Boolean(logoId);

  return (
    <div
      className="sym-logo"
      aria-label={hasLogo ? `${symbol} logo` : undefined}
      style={{
        background: bg ?? "var(--invest)",
        backgroundImage: hasLogo ? `url(/api/snaptrade/logos/${logoId})` : undefined,
        backgroundSize: "cover",
        backgroundPosition: "center",
        width: size,
        height: size,
        color: bg ? textOn(bg) : undefined,
      }}
    >
      {hasLogo ? null : txt}
    </div>
  );
}
