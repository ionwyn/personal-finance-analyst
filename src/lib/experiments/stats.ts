// ─── Is the difference real? ────────────────────────────────────────────────
// Pure. Everything compares two shares of people, because a person is what was
// assigned. Page views would look like far more evidence than they are: ten of them
// from one person don't say ten times as much.

export type Share = { of: number; reached: number };

/** The normal distribution's 97.5% point, for ranges that are right 95% of the time. */
const Z = 1.959964;
/**
 * Its 98.75% point. Two safety checks are two more chances to be fooled by luck, so each
 * gets half the room (Bonferroni).
 */
export const Z_SAFETY = 2.241403;
/** Its 80% point, for finding a real difference 8 times out of 10. */
const Z_POWER = 0.841621;

/** Chance that a normally distributed value is this far from the middle, or further. */
function tail(z: number) {
  // Abramowitz and Stegun 7.1.26, good to six decimals.
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const poly =
    t *
    (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  return poly * Math.exp(-x * x);
}

/** Wilson's interval, which also behaves with few people and shares near 0 or 1. */
function interval({ of, reached }: Share, z: number) {
  const p = reached / of;
  const middle = p + (z * z) / (2 * of);
  const spread = z * Math.sqrt((p * (1 - p)) / of + (z * z) / (4 * of * of));
  const scale = 1 + (z * z) / of;
  return { p, low: (middle - spread) / scale, high: (middle + spread) / scale };
}

/** How much higher the new share is, and the range it is very likely in (Newcombe 1998). */
export function difference(usual: Share, next: Share, z = Z) {
  if (usual.of === 0 || next.of === 0) return null;
  const a = interval(usual, z);
  const b = interval(next, z);
  const by = b.p - a.p;
  return {
    by,
    low: by - Math.hypot(b.p - b.low, a.high - a.p),
    high: by + Math.hypot(b.high - b.p, a.p - a.low),
  };
}
export type Difference = NonNullable<ReturnType<typeof difference>>;

/**
 * Chance of a split this uneven if it really were half and half. Very small means that
 * something decides who gets counted, and then no other number here can be trusted.
 */
export function evenSplitChance(usual: number, next: number) {
  const total = usual + next;
  return total === 0 ? 1 : tail((usual - next) / Math.sqrt(total));
}

/** People needed in each group to find a change of this size 8 times out of 10. */
export function peopleNeeded(usually: number, worthwhile: number) {
  const next = usually + worthwhile;
  const middle = (usually + next) / 2;
  const spread =
    Z * Math.sqrt(2 * middle * (1 - middle)) +
    Z_POWER * Math.sqrt(usually * (1 - usually) + next * (1 - next));
  return Math.ceil((spread / worthwhile) ** 2);
}
