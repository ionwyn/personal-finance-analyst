import type { Metadata } from "next";

import { CreditCard, Landmark, TrendingUp } from "lucide-react";

import { AccountRowMenu } from "@/components/actions/account-row-menu";
import { ItemActions } from "@/components/actions/item-actions";
import { PlaidLinkButton } from "@/components/actions/plaid-link-button";
import {
  BrokerageReturn,
  SnapTradeConnectionActions,
  SnapTradeLinkButton,
} from "@/components/actions/snaptrade-actions";
import { SyncAllButton } from "@/components/actions/sync-all-button";
import { InstitutionLogo } from "@/components/shared/institution-logo";
import { OriginalAmount } from "@/components/shared/original-amount";
import { PageHeader, StatusPill } from "@/components/ui";
import { getDashboardData } from "@/lib/analytics";
import { institutionKeyMatches, normalizeInstitutionName } from "@/lib/analytics/duplicates";
import {
  formatMoney,
  formatMonthDay,
  formatRelativeTime,
  formatYearMonth,
  plural,
} from "@/lib/format";
import { getSessionTenant } from "@/lib/session";
import { ownsBrokerageLogin } from "@/lib/tenant";
import { inVisitorZone } from "@/lib/visitor-zone";

import styles from "./accounts.module.scss";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Accounts" };

export default async function AccountsPage() {
  const { tenantSlug, isDemo } = await getSessionTenant();
  const data = await inVisitorZone(() => getDashboardData(tenantSlug));
  const institutions = data.institutions;
  const accountCount = institutions.reduce((s, i) => s + i.accounts.length, 0);

  // Institutions where a Plaid investment account looks like a SnapTrade duplicate.
  // Used to surface the same warning on the matching SnapTrade account rows.
  const duplicateInstitutionKeys = new Set(
    institutions
      .filter((i) => i.accounts.some((a) => a.possibleDuplicate))
      .map((i) => normalizeInstitutionName(i.institutionName))
      .filter(Boolean)
  );

  const lastSyncAt = institutions
    .map((p) => p.lastSyncAt)
    .filter((s): s is string => Boolean(s))
    .sort()
    .pop();

  const needAttention = institutions.filter(
    (i) => i.status === "ERROR" || i.status === "DISCONNECTED" || i.disconnectsAt
  ).length;

  const subLine = [
    plural(institutions.length, "bank"),
    plural(accountCount, "account"),
    lastSyncAt ? `updated ${formatRelativeTime(lastSyncAt)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <PageHeader
        title="Accounts"
        subtitle={subLine}
        actions={
          <>
            {!isDemo && (
              <SyncAllButton
                items={institutions.map((i) => ({ id: i.id, status: i.status }))}
                hasSnaptrade={data.investments.summary.connectionCount > 0}
              />
            )}
            {!isDemo && <PlaidLinkButton />}
          </>
        }
      />

      <div className="summary-bar">
        <div className="cell">
          <div className="lbl">Total assets</div>
          <div className="val pos">+{formatMoney(data.totals.totalAssets)}</div>
        </div>
        <div className="cell">
          <div className="lbl">Total liabilities</div>
          <div className="val">−{formatMoney(data.totals.totalLiabilities)}</div>
        </div>
        <div className="cell">
          <div className="lbl">Net worth</div>
          <div className="val">{formatMoney(data.totals.currentBalance)}</div>
        </div>
        <div className="cell">
          <div className="lbl">Bank connections</div>
          <div
            className="val"
            style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}
          >
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: "50%",
                background:
                  institutions.length === 0
                    ? "var(--text-4)"
                    : needAttention > 0
                      ? "var(--neg)"
                      : "var(--pos)",
              }}
            />
            <span
              style={{ fontFamily: "var(--font-sans)", fontWeight: 400, color: "var(--text-2)" }}
            >
              {institutions.length === 0
                ? "None yet"
                : needAttention > 0
                  ? `${needAttention} need${needAttention === 1 ? "s" : ""} attention`
                  : "All working"}
            </span>
          </div>
        </div>
      </div>

      {institutions.length === 0 ? (
        !isDemo && (
          <section className="empty-state">
            <h2>No banks linked yet</h2>
            <p>Link one to see its balances and transactions. The app can only read them.</p>
            <PlaidLinkButton />
          </section>
        )
      ) : (
        <div>
          {institutions.map((inst) => (
            <InstitutionCard key={inst.id} institution={inst} isDemo={isDemo} />
          ))}

          {!isDemo && <PlaidLinkButton />}
        </div>
      )}

      <InvestmentsSection
        data={data.investments}
        isDemo={isDemo}
        canLink={!isDemo && ownsBrokerageLogin({ slug: tenantSlug })}
        duplicateInstitutionKeys={duplicateInstitutionKeys}
      />

      <div className="foot-note">
        <span>
          Your bank sign-in stays with Plaid. This app can read your accounts, but it can&rsquo;t
          move money.
        </span>
      </div>
    </>
  );
}

function InvestmentsSection({
  data,
  isDemo,
  canLink,
  duplicateInstitutionKeys,
}: {
  data: Awaited<ReturnType<typeof getDashboardData>>["investments"];
  isDemo: boolean;
  canLink: boolean;
  duplicateInstitutionKeys: Set<string>;
}) {
  const { summary, accounts, connections } = data;

  return (
    <>
      <div className={styles.sectionDivider}>
        <span className={styles.sectionDividerLbl}>Investment accounts</span>
        <span className={styles.sectionDividerLine} />
        <span className={styles.sectionDividerMeta}>
          {accounts.length} {accounts.length === 1 ? "account" : "accounts"} ·{" "}
          {summary.positionCount} positions · SnapTrade
        </span>
      </div>

      {canLink && <BrokerageReturn className={styles.notice} />}

      {connections.map((connection) => (
        <BrokerageCard
          key={connection.id}
          connection={connection}
          accounts={accounts.filter((account) => account.connectionId === connection.id)}
          holdings={data.holdings}
          isDemo={isDemo}
          duplicateInstitutionKeys={duplicateInstitutionKeys}
        />
      ))}

      {canLink && (
        <div className={styles.addInstCard}>
          <SnapTradeLinkButton />
        </div>
      )}
    </>
  );
}

type Investments = Awaited<ReturnType<typeof getDashboardData>>["investments"];

function BrokerageCard({
  connection,
  accounts,
  holdings,
  isDemo,
  duplicateInstitutionKeys,
}: {
  connection: Investments["connections"][number];
  accounts: Investments["accounts"];
  holdings: Investments["holdings"];
  isDemo: boolean;
  duplicateInstitutionKeys: Set<string>;
}) {
  const name = accounts[0]?.institution ?? connection.institution;
  const tracked = new Set(accounts.filter((a) => a.tracked).map((a) => a.id));
  const own = holdings.filter((holding) => tracked.has(holding.accountId));
  const value = accounts.reduce((sum, a) => sum + (a.tracked ? a.totalValue : 0), 0);
  const gain = own.reduce((sum, holding) => sum + (holding.plCAD ?? 0), 0);
  const cost = own.reduce((sum, holding) => sum + (holding.costCAD ?? 0), 0);
  const sign = gain >= 0 ? "+" : "−";

  return (
    <div className={styles.instCard}>
      <div className={styles.instHead}>
        <InstitutionLogo
          name={name}
          logo={connection.institutionLogo}
          bg={connection.institutionLogoBg}
          className={styles.instLogo}
        />
        <div className={styles.instMeta}>
          <div className={styles.instName}>
            {name}
            <span className="status brokerage">
              <i className="pulse" />
              Brokerage
            </span>
            <StatusPill status={connection.status} />
          </div>
          <div className={styles.instSub}>
            <span>
              {accounts.length} {accounts.length === 1 ? "account" : "accounts"} · {own.length}{" "}
              {own.length === 1 ? "position" : "positions"}
            </span>
            <span className={styles.instSubSep}>·</span>
            <span>
              Last sync{" "}
              {connection.lastSyncAt ? formatRelativeTime(connection.lastSyncAt) : "never"}
            </span>
            {cost > 0 ? (
              <>
                <span className={styles.instSubSep}>·</span>
                <span style={{ color: "var(--invest)" }}>
                  P&amp;L {sign}
                  {formatMoney(Math.abs(gain))} ({sign}
                  {Math.abs((gain / cost) * 100).toFixed(2)}%)
                </span>
              </>
            ) : null}
          </div>
          {connection.status === "DISABLED" ? (
            <Notice tone="problem">
              This brokerage wants you to sign in again. Until then, its figures stay as they were.
              Reconnecting keeps your history.
            </Notice>
          ) : connection.status === "ERROR" ? (
            <Notice tone="problem">
              {connection.errorMessage ?? "The last sync didn’t work. Try again later."}
            </Notice>
          ) : null}
        </div>
        <div className={styles.instBalance}>
          <div className={styles.instBalanceV}>{formatMoney(value)}</div>
          <div className={styles.instBalanceL}>Portfolio</div>
        </div>
        {!isDemo && (
          <div className={styles.instActions}>
            <SnapTradeConnectionActions connectionId={connection.id} status={connection.status} />
          </div>
        )}
      </div>

      <div className={styles.acctList}>
        {accounts.map((a) => {
          const warnDuplicate =
            a.tracked && institutionKeyMatches(a.institution, duplicateInstitutionKeys);
          return (
            <div
              className={styles.acctRow}
              key={a.id}
              style={a.tracked ? undefined : { opacity: 0.8 }}
            >
              <div
                className={styles.acctIcon}
                style={{ width: 28, height: 28, color: "var(--invest)" }}
              >
                <TrendingUp size={14} />
              </div>
              <div>
                <div>
                  <span className={styles.acctName}>{a.name}</span>
                  <span className={styles.acctMask}>··{a.registration}</span>
                  {!a.tracked ? (
                    <span
                      style={{
                        marginLeft: 8,
                        fontSize: 12,
                        letterSpacing: 0.5,
                        padding: "1px 6px",
                        borderRadius: 4,
                        border: "1px solid var(--border)",
                        color: "var(--text-2)",
                      }}
                    >
                      Not counted
                    </span>
                  ) : null}
                </div>
                <div className={styles.acctType}>
                  {a.registration} · {a.currency}
                  {a.openedAt ? ` · opened ${formatYearMonth(a.openedAt)}` : ""}
                </div>
                {warnDuplicate ? (
                  <div style={{ marginTop: 3, fontSize: 12, color: "var(--neg)", maxWidth: 470 }}>
                    ⚠ Possibly also linked via Plaid — counting both double-counts this balance in
                    your net worth and totals. Untrack one from the ⋯ menu.
                  </div>
                ) : null}
              </div>
              <div className={styles.acctBal}>{formatMoney(a.totalValue)}</div>
              <AccountRowMenu
                accountName={a.name}
                accountId={a.id}
                tracked={a.tracked}
                source="snaptrade"
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Notice({ tone, children }: { tone: "problem" | "news"; children: React.ReactNode }) {
  return (
    <p className={tone === "problem" ? `${styles.notice} ${styles.problem}` : styles.notice}>
      {children}
    </p>
  );
}

type Institution = Awaited<ReturnType<typeof getDashboardData>>["institutions"][number];

/** The one thing worth knowing about a bank's connection, if there is one. */
function BankNotice({ institution: inst }: { institution: Institution }) {
  if (inst.status === "DISCONNECTED") {
    return (
      <Notice tone="problem">
        Link this bank again to keep it up to date. Your history stays.
      </Notice>
    );
  }
  if (inst.status === "ERROR") {
    return (
      <Notice tone="problem">
        {inst.errorCode === "ITEM_LOGIN_REQUIRED"
          ? "This bank wants you to sign in again. Until then, its figures stay as they were."
          : `The last sync didn’t work${inst.errorCode ? ` (${inst.errorCode})` : ""}. Try again later.`}
      </Notice>
    );
  }
  if (inst.disconnectsAt) {
    return (
      <Notice tone="problem">
        This bank stops updating around {formatMonthDay(inst.disconnectsAt)}. Sign in again before
        then to keep it connected.
      </Notice>
    );
  }
  if (inst.hasNewAccounts) {
    return <Notice tone="news">This bank has accounts that aren&rsquo;t here yet.</Notice>;
  }
  return null;
}

function InstitutionCard({ institution, isDemo }: { institution: Institution; isDemo: boolean }) {
  const inst = institution;

  return (
    <div className={styles.instCard}>
      <div className={styles.instHead}>
        <InstitutionLogo
          name={inst.institutionName}
          logo={inst.institutionLogo}
          className={styles.instLogo}
        />
        <div className={styles.instMeta}>
          <div className={styles.instName}>
            {inst.institutionName}
            <StatusPill status={inst.status} />
          </div>
          <div className={styles.instSub}>
            <span>
              {inst.accounts.length} {inst.accounts.length === 1 ? "account" : "accounts"}
            </span>
            <span className={styles.instSubSep}>·</span>
            <span>Last sync {inst.lastSyncAt ? formatRelativeTime(inst.lastSyncAt) : "never"}</span>
          </div>
          <BankNotice institution={inst} />
        </div>
        <div className={styles.instBalance}>
          <div className={styles.instBalanceV}>
            {inst.total < 0 ? "−" : ""}
            {formatMoney(Math.abs(inst.total))}
          </div>
          <div className={styles.instBalanceL}>Net</div>
        </div>
        {!isDemo && (
          <div className={styles.instActions}>
            <ItemActions
              itemId={inst.id}
              status={inst.status}
              disconnectsAt={inst.disconnectsAt}
              hasNewAccounts={inst.hasNewAccounts}
              canChooseAccounts
            />
          </div>
        )}
      </div>

      <div className={styles.acctList}>
        {inst.accounts.map((account) => {
          const kind = accountKind(account.type, account.subtype);
          const Icon =
            kind === "credit" ? CreditCard : kind === "investment" ? TrendingUp : Landmark;
          const warnDuplicate = account.possibleDuplicate && account.tracked;
          return (
            <div
              className={styles.acctRow}
              key={account.id}
              style={account.tracked ? undefined : { opacity: 0.8 }}
            >
              <div className={styles.acctIcon} style={{ width: 28, height: 28 }}>
                <Icon size={14} />
              </div>
              <div>
                <div>
                  <span className={styles.acctName}>{account.name}</span>
                  {account.mask ? <span className={styles.acctMask}>··{account.mask}</span> : null}
                  {!account.tracked ? (
                    <span
                      style={{
                        marginLeft: 8,
                        fontSize: 12,
                        letterSpacing: 0.5,
                        padding: "1px 6px",
                        borderRadius: 4,
                        border: "1px solid var(--border)",
                        color: "var(--text-2)",
                      }}
                    >
                      Not counted
                    </span>
                  ) : null}
                </div>
                <div className={styles.acctType}>
                  {accountTypeName(account.type, account.subtype)}
                </div>
                {warnDuplicate ? (
                  <div style={{ marginTop: 3, fontSize: 12, color: "var(--neg)", maxWidth: 470 }}>
                    ⚠ Possibly already tracked via SnapTrade — counting both double-counts this
                    balance in your net worth and totals. Untrack one from the ⋯ menu.
                  </div>
                ) : null}
              </div>
              <div
                className={styles.acctBal}
                // Owing money on a card is normal. A bank account below zero isn't.
                style={
                  kind === "depository" && account.currentBalance < 0
                    ? { color: "var(--neg)" }
                    : undefined
                }
              >
                {account.currentBalance < 0 ? "−" : ""}
                {formatMoney(Math.abs(account.currentBalance))}
                <OriginalAmount money={account.originalBalance} />
              </div>
              <AccountRowMenu
                accountName={account.name}
                accountId={account.id}
                tracked={account.tracked}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Plaid says "checking" and "credit card"; this says "Chequing" and "Credit card". */
function accountTypeName(type: string, subtype: string | null) {
  const name = subtype === "checking" ? "chequing" : (subtype ?? type);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function accountKind(type: string, subtype: string | null) {
  const t = (type + " " + (subtype ?? "")).toLowerCase();
  if (t.includes("credit") || t.includes("loan")) return "credit";
  if (t.includes("investment") || t.includes("retirement") || t.includes("brokerage"))
    return "investment";
  return "depository";
}
