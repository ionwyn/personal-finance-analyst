/**
 * The bars: x and top of each, on a 48px square, standing on y=38. Their tops draw a W, and the
 * last one, in amber, is today. `scripts/make-icons.ts` draws the icons from the same numbers.
 */
export const LOGO_BARS = [
  [7, 17],
  [15.5, 29],
  [24, 22],
  [32.5, 29],
  [41, 10],
] as const;
export const LOGO_BASE = 38;
export const LOGO_STROKE = 5.6;

export function Logo({
  size = 24,
  title,
  className,
}: {
  size?: number;
  /** Only where the name isn't written next to it. */
  title?: string;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      strokeWidth={LOGO_STROKE}
      strokeLinecap="round"
      className={className}
      style={{ flexShrink: 0 }}
      {...(title ? { role: "img", "aria-label": title } : { "aria-hidden": true })}
    >
      {LOGO_BARS.map(([x, top], index) => (
        <path
          key={x}
          d={`M${x} ${LOGO_BASE}V${top}`}
          stroke={index === LOGO_BARS.length - 1 ? "var(--accent)" : "var(--text)"}
        />
      ))}
    </svg>
  );
}
