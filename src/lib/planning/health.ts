// ─── Financial health check ─────────────────────────────────────────────────
// Four common rules of thumb, each scored in the open. A check without data is
// left out rather than scored zero, so the total never punishes a missing link.

export type HealthCheckId = "cushion" | "savings_rate" | "card_use" | "cash_flow";

export type HealthCheck = {
  id: HealthCheckId;
  label: string;
  /** 0–100 */
  score: number;
  value: string;
  detail: string;
};

export type HealthInput = {
  /** Money in chequing and savings. */
  cash: number;
  monthlySpending: number;
  monthlyIncome: number;
  /** How many whole months those two are the average of. */
  monthsMeasured: number;
  cardOwed: number;
  cardLimit: number;
  lowestForecast: number | null;
  lowBalanceAlert: number;
};

export type HealthReport = { score: number | null; checks: HealthCheck[] };

const clamp = (value: number) => Math.round(Math.min(100, Math.max(0, value)));

export function checkFinancialHealth(input: HealthInput): HealthReport {
  const checks: HealthCheck[] = [];

  if (input.monthlySpending > 0) {
    const months = Math.max(0, input.cash) / input.monthlySpending;
    checks.push({
      id: "cushion",
      label: "Emergency cushion",
      score: clamp((months / 6) * 100),
      value: `${months.toFixed(1)} months`,
      detail:
        months >= 6
          ? "Your cash covers six months of spending or more."
          : `Your cash covers ${months.toFixed(1)} months of spending. Three to six is the usual goal.`,
    });
  }

  if (input.monthlyIncome > 0) {
    const rate = ((input.monthlyIncome - input.monthlySpending) / input.monthlyIncome) * 100;
    const period =
      input.monthsMeasured > 1 ? `the last ${input.monthsMeasured} full months` : "last month";
    checks.push({
      id: "savings_rate",
      label: "Money kept",
      score: clamp((rate / 20) * 100),
      value: `${Math.round(rate)}%`,
      detail:
        rate >= 20
          ? `Over ${period}, you kept a fifth of your income or more.`
          : rate > 0
            ? `Over ${period}, you kept ${Math.round(rate)}% of your income. 20% is a common goal.`
            : `Over ${period}, you spent more than you brought in.`,
    });
  }

  if (input.cardLimit > 0) {
    const use = (input.cardOwed / input.cardLimit) * 100;
    checks.push({
      id: "card_use",
      label: "Card use",
      score: clamp(100 - Math.max(0, use - 10) * (100 / 60)),
      value: `${Math.round(use)}%`,
      detail:
        use <= 30
          ? "You use less than 30% of your card limits, which credit scores favour."
          : `You use ${Math.round(use)}% of your card limits. Under 30% is better for your credit score.`,
    });
  }

  if (input.lowestForecast !== null) {
    const lowest = input.lowestForecast;
    checks.push({
      id: "cash_flow",
      label: "Next 60 days",
      score: lowest < 0 ? 0 : lowest < input.lowBalanceAlert ? 50 : 100,
      value: lowest < 0 ? "Overdrawn" : lowest < input.lowBalanceAlert ? "Tight" : "Covered",
      detail:
        lowest < 0
          ? "Chequing is on course to go below zero."
          : lowest < input.lowBalanceAlert
            ? "Chequing is on course to dip below your cushion."
            : "Bills and everyday spending are covered.",
    });
  }

  return {
    score: checks.length
      ? Math.round(checks.reduce((sum, check) => sum + check.score, 0) / checks.length)
      : null,
    checks,
  };
}
