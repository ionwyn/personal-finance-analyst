import { randomBytes } from "node:crypto";

import { prisma } from "@/lib/prisma";
import { encryptToken } from "@/lib/security/token-crypto";
import { POLICY_VERSION } from "@/lib/telemetry/contract/events";
import { getUserTenant, ownWorkspaceSlug } from "@/lib/tenant";

import { fillTables, MARKED_MONEY, privateTables, type Rows, type Structure } from "./fill-tables";

// For tests: people with something to hide, and people who shouldn't see it.

const DAY = 86_400_000;
/** Not Math.random(): these end up in ids and sign-ins, and the security scan flags it there. */
const random = () => randomBytes(4).toString("hex");
/** Everyone made by one test file, so that they can be deleted together. */
export const domain = `isolation-${Date.now()}-${random()}.test`;
/** Everyone holds and watches the same made-up share, so its page can be opened by anyone. */
export const SYMBOL = "ZZQX";
let made = 0;
const bankTokens: string[] = [];

export type Person = {
  /** In every text and id that belongs to this person, so a leak can be recognised. */
  mark: string;
  rows: Rows;
  /** What the sign-in library answers for them. */
  signedIn: { session: Record<string, unknown>; user: Record<string, unknown> };
};

const newMark = (name: string) => `${name}x${++made}x${random()}`;

/** What has to make sense, rather than be made up, in the tables that are one person's own. */
const ownValues = () => ({
  AuthSession: { expiresAt: new Date(Date.now() + DAY) },
  EnrollmentTicket: { expiresAt: new Date(Date.now() + DAY) },
  HabitPeriod: { startedAt: new Date(Date.now() - 3 * DAY) },
  HabitEvent: { symbol: SYMBOL },
  DecisionNote: { symbol: SYMBOL, reviewedAt: null },
  TelemetryIdentity: { enabled: true, policyVersion: POLICY_VERSION, tipsOffAt: null },
  // platform.integration.test.ts runs at the same time and sends every sent event again.
  UsageEvent: { forwardedAt: null },
});

/** Someone with their own workspace. `rows` holds one row in every table that can be theirs. */
export async function personWithEverything(structure: Structure, name = "anna"): Promise<Person> {
  const mark = newMark(name);
  const email = `${mark}@${domain}`;
  await prisma.accessGrant.create({ data: { email, role: "MEMBER", invitedBy: "test" } });

  const logo = await prisma.snapTradeSecurityLogo.create({
    data: {
      id: `${mark}-logo`,
      sourceUrl: `https://logos.${domain}/${mark}.png`,
      status: "READY",
      contentType: "image/png",
      data: Buffer.from(mark),
      fetchedAt: new Date(),
    },
  });
  const accessTokenEncrypted = encryptToken(`${mark}-token`);
  bankTokens.push(accessTokenEncrypted);
  const today = new Date(new Date().toISOString().slice(0, 10));
  const rows = await fillTables(structure, mark, {
    ...ownValues(),
    Tenant: { slug: ownWorkspaceSlug(`${mark}-User`), kind: "PERSONAL" },
    User: { email },
    PlaidItem: { accessTokenEncrypted, status: "IDLE" },
    PlaidAccount: { type: "depository", subtype: "checking", isoCurrencyCode: "CAD" },
    PlaidTransaction: { date: today, isoCurrencyCode: "CAD", supersededById: null, cycleId: null },
    BalanceSnapshot: { isoCurrencyCode: "CAD" },
    SnapTradeConnection: { disabledAt: null },
    SnapTradeAccount: { currency: "CAD" },
    SnapTradePosition: { symbol: SYMBOL, currency: "CAD", logoId: logo.id },
    SnapTradeCashBalance: { currency: "CAD" },
    SnapTradeActivity: { symbol: SYMBOL, currency: "CAD" },
    BrokerLedgerEntry: { symbol: SYMBOL, currency: "CAD" },
    PayCycle: {
      startDate: new Date(today.getTime() - 3 * DAY),
      endDate: new Date(today.getTime() + 11 * DAY),
      closedAt: null,
    },
    RecurringExpense: { frequency: "monthly", dismissedAt: null },
    PlaidRecurringStream: { isoCurrencyCode: "CAD" },
    UserSettings: { ccPaymentDayOfMonth: 15, setupFinishedAt: new Date(), cyclesDrawnFor: null },
    FinancialPlan: { currentAge: 40 },
    Debt: { accountId: null },
    WatchlistItem: { symbol: SYMBOL },
  });
  return { mark, rows, signedIn: { session: rows.get("AuthSession")!, user: rows.get("User")! } };
}

/** The email addresses of a couple, for ADMIN_EMAILS: they share the owner's workspace. */
export const couple = { anna: `anna-partner@${domain}`, paul: `paul-partner@${domain}` };

/** One half of the couple. `rows` holds what's theirs alone. */
export async function partner(structure: Structure, who: keyof typeof couple): Promise<Person> {
  const mark = newMark(who);
  const user = await prisma.user.create({
    data: { id: `${mark}-User`, email: couple[who], name: who },
  });
  const tenant = await getUserTenant(user.id);
  const rows = await fillTables(
    structure,
    mark,
    ownValues(),
    privateTables(structure),
    new Map<string, Record<string, unknown>>([
      ["Tenant", tenant!],
      ["User", user],
    ])
  );
  return { mark, rows, signedIn: { session: rows.get("AuthSession")!, user } };
}

/** Someone who may sign in, and has nothing yet. */
export async function stranger(): Promise<Person["signedIn"]> {
  const mark = `ben${++made}`;
  const email = `${mark}@${domain}`;
  await prisma.accessGrant.create({ data: { email, role: "MEMBER", invitedBy: "test" } });
  const user = await prisma.user.create({ data: { email, name: "Ben" } });
  return { user, session: await newSession(user.id) };
}

export const newSession = (userId: string) =>
  prisma.authSession.create({
    data: {
      userId,
      token: `${domain}-${++made}-${random()}`,
      expiresAt: new Date(Date.now() + DAY),
    },
  });

/** Every piece of someone's data that turns up in `text`. Empty is what we want. */
export function leaks(person: Person, text: string): string[] {
  const own = new RegExp(`.{0,40}${person.mark}.{0,40}`, "gi");
  const [whole] = String(MARKED_MONEY).split(".");
  const money = new RegExp(`.{0,40}${whole.slice(0, 3)}[,\\s]?${whole.slice(3)}.{0,20}`, "g");
  return [...(text.match(own) ?? []), ...(text.match(money) ?? [])];
}

export async function deleteEveryone() {
  const users = await prisma.user.findMany({ where: { email: { endsWith: domain } } });
  const ids = users.map((user) => user.id);
  await prisma.tenant.deleteMany({ where: { slug: { in: ids.map(ownWorkspaceSlug) } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  await prisma.accessGrant.deleteMany({ where: { email: { endsWith: domain } } });
  await prisma.accessAudit.deleteMany({ where: { targetEmail: { endsWith: domain } } });
  await prisma.snapTradeSecurityLogo.deleteMany({ where: { sourceUrl: { contains: domain } } });
  await prisma.plaidRevocation.deleteMany({ where: { accessTokenEncrypted: { in: bankTokens } } });
}
