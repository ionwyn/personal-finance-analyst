import { PlaidItemStatus } from "@prisma/client";

import { getInsights } from "@/lib/insights/getInsights";
import type { Insight } from "@/lib/insights/rules";
import type { NotificationChoices, NotificationKind } from "@/lib/notifications/kinds";
import type { PushMessage } from "@/lib/notifications/push";
import { needsNewSignIn } from "@/lib/plaid/errors";
import { prisma } from "@/lib/prisma";

/** A failed sync is often over by the next one. After this long, it isn't. */
export const SILENT_BANK_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

export type Alert = {
  kind: NotificationKind;
  /** The same for as long as it's the same news. */
  key: string;
  /** For a locked screen, where anyone can read it: no names and no amounts. */
  plain: PushMessage;
  detailed: PushMessage;
};

type Bank = {
  id: string;
  institutionName: string | null;
  errorCode: string | null;
  lastSyncAt: Date | null;
  createdAt: Date;
};

/** For a bank whose last sync failed. */
export function bankAlert(bank: Bank, now: Date): Alert | null {
  const signIn = needsNewSignIn(bank.errorCode);
  const lastWorked = bank.lastSyncAt ?? bank.createdAt;
  if (!signIn && now.getTime() - lastWorked.getTime() < SILENT_BANK_DAYS * DAY_MS) return null;

  // Changes once it works again, so the next time it breaks is news.
  const key = `bank:${bank.id}:${lastWorked.getTime()}`;
  const problem = signIn ? "needs you to sign in again" : "has stopped updating";
  const message = {
    body: signIn ? "Until then, it can't update." : "Its figures may be out of date.",
    path: "/app/accounts",
    tag: key,
  };
  return {
    kind: "bank",
    key,
    plain: { title: `A bank ${problem}`, ...message },
    detailed: { title: `${bank.institutionName ?? "A bank"} ${problem}`, ...message },
  };
}

/** Of the dashboard's "For you" notes, the few that can't wait until someone opens the app. */
export function insightAlert(insight: Insight): Alert | null {
  // Below their cushion is worth a note there. Only running out is worth interrupting for.
  if (insight.kind === "low_balance" && insight.tone === "alert") {
    // Not the insight's own key, which starts over when the date moves into the next month.
    const where = { path: "/app/plan", tag: "low-balance" };
    return {
      kind: "lowBalance",
      key: "low-balance",
      plain: { title: "Your chequing could run out", body: "Open the app to see when.", ...where },
      detailed: { title: insight.title, body: insight.detail, ...where },
    };
  }
  // Told while there's still time: signing in before that day keeps the bank going.
  if (insight.kind === "sync_ending") {
    const where = { path: "/app/accounts", tag: insight.key };
    return {
      kind: "bank",
      key: insight.key,
      plain: {
        title: "A bank will stop updating soon",
        body: "Sign in again before then and nothing is missed.",
        ...where,
      },
      detailed: { title: insight.title, body: insight.detail, ...where },
    };
  }
  if (insight.kind === "double_charge") {
    const where = { path: "/app/transactions", tag: insight.key };
    return {
      kind: "doubleCharge",
      key: insight.key,
      plain: {
        title: "You may have been charged twice",
        body: "Open the app to check the charges.",
        ...where,
      },
      detailed: { title: insight.title, body: insight.detail, ...where },
    };
  }
  return null;
}

/** What is worth telling about this workspace now. Call it in the person's own timezone. */
export async function findAlerts(
  tenantId: string,
  choices: NotificationChoices,
  now: Date
): Promise<Alert[]> {
  const [banks, insights] = await Promise.all([
    choices.bank
      ? prisma.plaidItem.findMany({ where: { tenantId, status: PlaidItemStatus.ERROR } })
      : [],
    choices.bank || choices.lowBalance || choices.doubleCharge ? getInsights(tenantId, now) : [],
  ]);
  return [...banks.map((bank) => bankAlert(bank, now)), ...insights.map(insightAlert)].filter(
    (alert): alert is Alert => alert !== null && choices[alert.kind]
  );
}
