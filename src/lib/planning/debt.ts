// ─── Debt payoff simulation ─────────────────────────────────────────────────
// Month by month: interest is added, every debt gets its minimum, and whatever is
// left of the monthly budget goes to one debt at a time. When a debt is gone, its
// minimum joins the extra, which is what makes either method work.

export type DebtInput = {
  id: string;
  name: string;
  balance: number;
  aprPct: number;
  minPayment: number;
};

/**
 * avalanche: highest rate first (least interest).
 * snowball: smallest balance first (quickest win).
 * minimum: no extra, and freed-up minimums aren't redirected.
 */
export type PayoffStrategy = "avalanche" | "snowball" | "minimum";

export type PayoffResult = {
  strategy: PayoffStrategy;
  /** Months until everything is paid, or null if the payments never get there. */
  months: number | null;
  totalInterest: number;
  /** Total owed at the end of each month; index 0 is today. */
  balances: number[];
  payoffs: { id: string; name: string; month: number }[];
};

export const MAX_MONTHS = 600;
const PAID = 0.005;

export function simulatePayoff(
  debts: DebtInput[],
  extraPerMonth: number,
  strategy: PayoffStrategy
): PayoffResult {
  const open = debts
    .filter((debt) => debt.balance > PAID)
    .map((debt) => ({ ...debt, balance: debt.balance }));
  const budget = open.reduce((sum, debt) => sum + debt.minPayment, 0) + Math.max(0, extraPerMonth);

  const owed = () => open.reduce((sum, debt) => sum + debt.balance, 0);
  const balances = [owed()];
  const payoffs: PayoffResult["payoffs"] = [];
  let totalInterest = 0;
  let month = 0;

  while (owed() > PAID && month < MAX_MONTHS) {
    month += 1;
    let available = budget;

    for (const debt of open) {
      if (debt.balance <= PAID) continue;
      const interest = debt.balance * (debt.aprPct / 100 / 12);
      totalInterest += interest;
      debt.balance += interest;
      const payment = Math.min(debt.minPayment, debt.balance);
      debt.balance -= payment;
      available -= payment;
    }

    if (strategy !== "minimum") {
      for (const debt of priority(open, strategy)) {
        if (available <= PAID) break;
        const payment = Math.min(available, debt.balance);
        debt.balance -= payment;
        available -= payment;
      }
    }

    for (const debt of open) {
      if (debt.balance <= PAID && !payoffs.some((p) => p.id === debt.id)) {
        debt.balance = 0;
        payoffs.push({ id: debt.id, name: debt.name, month });
      }
    }

    const total = owed();
    balances.push(total);
    // Interest is outrunning the payments. More months won't change that.
    if (month >= 12 && total >= balances[month - 12]) break;
  }

  return {
    strategy,
    months: owed() <= PAID ? month : null,
    totalInterest,
    balances,
    payoffs,
  };
}

function priority<T extends DebtInput>(debts: T[], strategy: "avalanche" | "snowball"): T[] {
  return debts
    .filter((debt) => debt.balance > PAID)
    .sort((a, b) =>
      strategy === "avalanche"
        ? b.aprPct - a.aprPct || a.balance - b.balance
        : a.balance - b.balance || b.aprPct - a.aprPct
    );
}
