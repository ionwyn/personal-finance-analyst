import type { ScopedFilters } from "@/lib/assistant/query";
import { addUtcDays, fromISODate, toISODate } from "@/lib/calendar/dates";
import { getInsights } from "@/lib/insights/getInsights";
import type { Insight } from "@/lib/insights/rules";
import { type PayoffResult, simulatePayoff } from "@/lib/planning/debt";
import { eventName, type Forecast, forecastCash, judgeWhatIf } from "@/lib/planning/forecast";
import { getPlanData, type PlanData } from "@/lib/planning/getPlanData";

// Evidence for questions about the future. The app does the arithmetic here; the
// model only reports it.

const FORECAST_DAYS = 60;

export type CashForecastEvidence = {
  plan: PlanData;
  forecast: Forecast;
  purchase: { amount: number; date: string; result: Forecast; verdict: string } | null;
};

export function assembleCashForecast(plan: PlanData, filters: ScopedFilters): CashForecastEvidence {
  const run = (events = plan.forecast.events) =>
    forecastCash({
      today: plan.today,
      days: FORECAST_DAYS,
      startBalance: plan.forecast.startBalance,
      events,
      everyday: plan.forecast.everyday,
      lowBalanceAlert: plan.settings.lowBalanceAlert,
    });
  const forecast = run();
  const amount = filters.targetAmount;
  if (!amount) return { plan, forecast, purchase: null };

  const tomorrow = toISODate(addUtcDays(fromISODate(plan.today), 1));
  const lastDay = toISODate(addUtcDays(fromISODate(plan.today), FORECAST_DAYS));
  const asked = filters.to ?? filters.from ?? tomorrow;
  const date = asked < tomorrow ? tomorrow : asked > lastDay ? lastDay : asked;
  const result = run([
    ...plan.forecast.events,
    { date, label: "The purchase", amount: -amount, kind: "whatif" },
  ]);
  const verdict = judgeWhatIf(result, plan.settings.lowBalanceAlert).headline;
  return { plan, forecast, purchase: { amount, date, result, verdict } };
}

const money = (n: number, currency: string) =>
  `${n < 0 ? "-" : ""}${currency} ${Math.abs(n).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export function serializeCashForecast(e: CashForecastEvidence, currency: string): string {
  const { plan, forecast, purchase } = e;
  const $ = (n: number) => money(n, currency);
  const source = plan.forecast;
  const lines = [
    `CASH FORECAST (chequing, next ${FORECAST_DAYS} days, an estimate):`,
    `- Balance today: ${$(source.startBalance)}`,
    `- Cushion the user wants to keep: ${$(plan.settings.lowBalanceAlert)}`,
    `- Lowest point: ${$(forecast.lowest.balance)} on ${forecast.lowest.date}`,
    `- Balance after ${FORECAST_DAYS} days: ${$(forecast.endBalance)}`,
    `- First day below zero: ${forecast.firstBelowZero ?? "none"}`,
    `- First day below the cushion: ${forecast.firstBelowAlert ?? "none"}`,
    `- Free to spend while keeping the cushion: ${$(Math.max(0, forecast.lowest.balance - plan.settings.lowBalanceAlert))}`,
    `- Everyday spending assumed: ${$(source.everyday.perDay)} a day`,
    `- Money in savings, not counted above: ${$(source.savingsBalance)}`,
  ];
  if (purchase) {
    lines.push(
      "",
      `PURCHASE CHECK (${$(purchase.amount)} on ${purchase.date}):`,
      `- VERDICT: ${purchase.verdict}`,
      `- Lowest point with the purchase: ${$(purchase.result.lowest.balance)} on ${purchase.result.lowest.date}`
    );
  }
  lines.push("", "EXPECTED IN AND OUT:");
  if (source.events.length === 0) lines.push("- (no pay or bills on the calendar)");
  for (const event of source.events.slice(0, 20)) {
    lines.push(
      `- ${event.date}: ${eventName(event)} ${event.amount > 0 ? "+" : ""}${$(event.amount)}`
    );
  }
  if (!source.pay) lines.push("NOTE: no regular pay was found, so none is included.");
  if (source.unconfirmedBills > 0) {
    lines.push(
      `NOTE: ${source.unconfirmedBills} possible bills aren't confirmed, so they aren't included.`
    );
  }
  return lines.join("\n");
}

export function serializeDebtPayoff(
  plan: PlanData,
  filters: ScopedFilters,
  currency: string
): string {
  const $ = (n: number) => money(n, currency);
  const lines = ["DEBT PAYOFF PLAN (server-computed):"];
  const owed = plan.debts.filter((d) => d.balance > 0);
  if (owed.length === 0) return `${lines[0]}\n- The user has no debts on record.`;

  for (const debt of owed) {
    lines.push(
      `- ${debt.name}: ${$(debt.balance)}` +
        (debt.aprPct === null || !debt.minPayment
          ? " (interest rate and minimum payment not entered)"
          : ` at ${debt.aprPct}%, minimum ${$(debt.minPayment)} a month`)
    );
  }
  const inputs = owed.flatMap((d) =>
    d.aprPct !== null && d.minPayment
      ? [
          {
            id: d.id ?? d.accountId ?? d.name,
            name: d.name,
            balance: d.balance,
            aprPct: d.aprPct,
            minPayment: d.minPayment,
          },
        ]
      : []
  );
  if (inputs.length === 0) {
    lines.push("NOTE: rates and minimums can be added under Planning > Debt payoff to compare.");
    return lines.join("\n");
  }

  const extra = filters.targetAmount ?? plan.settings.extraDebtPayment;
  const describe = (label: string, r: PayoffResult) =>
    `- ${label}: ${
      r.months === null
        ? "never paid off, because the payments don't cover the interest"
        : `paid off in ${r.months} months with ${$(r.totalInterest)} interest; order: ${r.payoffs.map((p) => p.name).join(", ")}`
    }`;
  lines.push(
    "",
    `PAYOFF COMPARISON (with ${$(extra)} extra a month):`,
    describe("Highest rate first", simulatePayoff(inputs, extra, "avalanche")),
    describe("Smallest balance first", simulatePayoff(inputs, extra, "snowball")),
    describe("Minimums only", simulatePayoff(inputs, 0, "minimum"))
  );
  return lines.join("\n");
}

export function serializeCheckup(plan: PlanData, insights: Insight[], currency: string): string {
  const lines = [
    "MONEY CHECKUP (server-computed):",
    `- Overall: ${plan.health.score === null ? "not enough data yet" : `${plan.health.score} out of 100`}`,
  ];
  for (const check of plan.health.checks) {
    lines.push(`- ${check.label}: ${check.value} (scores ${check.score} of 100). ${check.detail}`);
  }
  lines.push(
    `- Average month over ${plan.monthly.monthsMeasured} full months: income ${money(plan.monthly.income, currency)}, spending ${money(plan.monthly.spending, currency)}`,
    "",
    "WORTH KNOWING NOW (most important first):"
  );
  if (insights.length === 0) lines.push("- Nothing needs attention.");
  for (const insight of insights.slice(0, 8)) {
    lines.push(`- [${insight.tone}] ${insight.title}. ${insight.detail}`);
  }
  return lines.join("\n");
}

export async function fetchCashForecast(
  tenantId: string,
  filters: ScopedFilters,
  currency: string
): Promise<string> {
  return serializeCashForecast(
    assembleCashForecast(await getPlanData(tenantId), filters),
    currency
  );
}

export async function fetchDebtPayoff(
  tenantId: string,
  filters: ScopedFilters,
  currency: string
): Promise<string> {
  return serializeDebtPayoff(await getPlanData(tenantId), filters, currency);
}

export async function fetchCheckup(tenantId: string, currency: string): Promise<string> {
  const [plan, insights] = await Promise.all([getPlanData(tenantId), getInsights(tenantId)]);
  return serializeCheckup(plan, insights, currency);
}
