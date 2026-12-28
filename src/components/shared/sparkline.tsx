const WIDTH = 100;
const HEIGHT = 100;

/** A line without axes. It stretches to fill its box, and stays as thin. */
export function Sparkline({
  data,
  color = "var(--accent)",
  width = "100%",
  height = "100%",
  fill = false,
  floor = 0,
}: {
  data: number[];
  color?: string;
  width?: number | string;
  height?: number | string;
  fill?: boolean;
  /** How far above the bottom the lowest point sits, in percent. */
  floor?: number;
}) {
  if (!data?.length) return null;

  const min = Math.min(...data);
  const range = Math.max(...data) - min || 1;
  const stepX = data.length > 1 ? WIDTH / (data.length - 1) : 0;
  const path = data
    .map((value, i) => {
      const y = HEIGHT - floor - ((value - min) / range) * (HEIGHT - floor);
      return `${i === 0 ? "M" : "L"}${(i * stepX).toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      width={width}
      height={height}
      preserveAspectRatio="none"
      overflow="visible"
      aria-hidden="true"
    >
      {fill ? (
        <path d={`${path} L${WIDTH},${HEIGHT} L0,${HEIGHT} Z`} fill={color} fillOpacity={0.12} />
      ) : null}
      <path
        d={path}
        stroke={color}
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
