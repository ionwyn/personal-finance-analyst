/** A goal that fills up from transfers to a place someone saves to. */
export type TrackedGoal = {
  id: string;
  target: number;
  /** Words on the statement that mean money went to this place. */
  pattern: string;
  startDate: Date | null;
  targetDate: Date | null;
  createdAt: Date;
};

export type SavingsMove = {
  /** What the statement says. */
  text: string;
  accountId: string;
  /** Positive went to the place, negative came back. */
  amount: number;
  date: Date;
};

const DAY_MS = 24 * 60 * 60 * 1000;
/** How long the two sides of one transfer can be apart. */
const SAME_TRANSFER_MS = 5 * DAY_MS;

export function matchesPattern(text: string, pattern: string): boolean {
  return pattern !== "" && text.toUpperCase().includes(pattern.toUpperCase());
}

/**
 * When the place itself is linked too, money sent there shows up twice: leaving one account and
 * arriving in the other. The arrival isn't money coming back.
 */
function withoutArrivals(moves: SavingsMove[]): SavingsMove[] {
  const sent = moves.filter((move) => move.amount > 0);
  return moves.filter((move) => {
    if (move.amount >= 0) return true;
    const other = sent.findIndex(
      (out) =>
        out.accountId !== move.accountId &&
        Math.abs(out.amount + move.amount) < 0.005 &&
        Math.abs(out.date.getTime() - move.date.getTime()) <= SAME_TRANSFER_MS
    );
    if (other === -1) return true;
    sent.splice(other, 1);
    return false;
  });
}

/**
 * How much of what was saved belongs to each goal. Every dollar counts for one goal only: goals
 * that share a place fill up one after the other, the one due soonest first. Money taken back out
 * comes off in the opposite order.
 */
export function allocateSavings(goals: TrackedGoal[], moves: SavingsMove[]): Map<string, number> {
  const saved = new Map(goals.map((goal) => [goal.id, 0]));
  const due = (goal: TrackedGoal) => goal.targetDate?.getTime() ?? Number.POSITIVE_INFINITY;
  const inOrder = [...goals].sort((a, b) =>
    due(a) === due(b) ? a.createdAt.getTime() - b.createdAt.getTime() : due(a) - due(b)
  );
  const byDate = withoutArrivals(moves).sort(
    (a, b) => a.date.getTime() - b.date.getTime() || b.amount - a.amount
  );

  for (const move of byDate) {
    const open = inOrder.filter(
      (goal) =>
        matchesPattern(move.text, goal.pattern) && (!goal.startDate || goal.startDate <= move.date)
    );
    if (open.length === 0) continue;
    const has = (goal: TrackedGoal) => saved.get(goal.id) ?? 0;

    if (move.amount > 0) {
      let left = move.amount;
      for (const goal of open) {
        const part = Math.min(left, Math.max(0, goal.target - has(goal)));
        saved.set(goal.id, has(goal) + part);
        left -= part;
      }
      // All of them are full. Someone can save more than they planned to.
      const last = open[open.length - 1];
      saved.set(last.id, has(last) + left);
    } else {
      let left = -move.amount;
      for (const goal of [...open].reverse()) {
        const part = Math.min(left, has(goal));
        saved.set(goal.id, has(goal) - part);
        left -= part;
      }
    }
  }
  return new Map([...saved].map(([id, amount]) => [id, Math.round(amount * 100) / 100]));
}
