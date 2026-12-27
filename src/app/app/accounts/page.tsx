import { CreditCard, Landmark, TrendingUp } from "lucide-react";

import { AccountRowMenu } from "@/components/actions/account-row-menu";
import { ItemActions } from "@/components/actions/item-actions";
import { PlaidLinkButton } from "@/components/actions/plaid-link-button";
import {
  SnapTradeConnectionActions,
  SnapTradeLinkButton,
  SnapTradeSyncButton,
} from "@/components/actions/snaptrade-actions";
import { SyncAllButton } from "@/components/actions/sync-all-button";
import { InstitutionLogo } from "@/components/shared/institution-logo";
import { OriginalAmount } from "@/components/shared/original-amount";
import { PageHeader, StatusPill } from "@/components/ui";
import { getDashboardData } from "@/lib/analytics";
import { institutionKeyMatches, normalizeInstitutionName } from "@/lib/analytics/duplicates";
import { formatMoney, formatRelativeTime, formatYearMonth, plural } from "@/lib/format";
import { getSessionTenant } from "@/lib/session";
import { ownsBrokerageLogin } from "@/lib/tenant";
import { inVisitorZone } from "@/lib/visitor-zone";

import styles from "./accounts.module.scss";

export const dynamic = "force-dynamic";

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
    (i) => i.status === "ERROR" || i.status === "DISCONNECTED"
  ).length;

  const subLine = [
    plural(institutions.length, "BANK"),
    plural(accountCount, "ACCOUNT"),
    lastSyncAt ? `UPDATED ${formatRelativeTime(lastSyncAt).toUpperCase()}` : null,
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
          <div className="val neg">−{formatMoney(data.totals.totalLiabilities)}</div>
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
  const { summary, accounts } = data;
  const plPos = summary.plCAD >= 0;
  const connectionIds = [...new Set(accounts.map((account) => account.connectionId))];
  const singleConnectionId = connectionIds.length === 1 ? connectionIds[0] : null;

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

      {accounts.length > 0 ? (
        <div className={styles.instCard}>
          <div className={styles.instHead}>
            <InstitutionLogo
              name={summary.institution}
              logo={summary.institutionLogo}
              bg={summary.institutionLogoBg}
              className={styles.instLogo}
            />
            <div className={styles.instMeta}>
              <div className={styles.instName}>
                {summary.institution}
                <span className="status brokerage">
                  <i className="pulse" />
                  BROKERAGE
                </span>
                <StatusPill status={summary.status} />
              </div>
              <div className={styles.instSub}>
                <span>
                  {accounts.length} {accounts.length === 1 ? "account" : "accounts"} ·{" "}
                  {summary.positionCount} positions
                </span>
                <span className={styles.instSubSep}>·</span>
                <span>
                  Last sync {summary.lastSync ? formatRelativeTime(summary.lastSync) : "never"}
                </span>
                <span className={styles.instSubSep}>·</span>
                <span style={{ color: "var(--invest)" }}>
                  P&amp;L {plPos ? "+" : "−"}
                  {formatMoney(Math.abs(summary.plCAD))} ({plPos ? "+" : "−"}
                  {Math.abs(summary.plPct).toFixed(2)}%)
                </span>
                {summary.errorCode || summary.errorMessage ? (
                  <>
                    <span className={styles.instSubSep}>·</span>
                    <span style={{ color: "var(--neg)" }}>
                      {summary.errorCode ?? "ERROR"}
                      {summary.failingConnectionCount > 1
                        ? ` (${summary.failingConnectionCount} connections)`
                        : ""}
                    </span>
                  </>
                ) : null}
              </div>
              {summary.errorMessage ? (
                <div className={styles.instSub} style={{ color: "var(--neg)", marginTop: 4 }}>
                  {summary.errorMessage}
                </div>
              ) : null}
            </div>
            <div className={styles.instBalance}>
              <div className={styles.instBalanceV}>{formatMoney(summary.portfolioCAD)}</div>
              <div className={styles.instBalanceL}>Portfolio</div>
            </div>
            {!isDemo && (
              <div className={styles.instActions}>
                {singleConnectionId ? (
                  <SnapTradeConnectionActions connectionId={singleConnectionId} />
                ) : (
                  <SnapTradeSyncButton compact />
                )}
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
                          NOT COUNTED
                        </span>
                      ) : null}
                    </div>
                    <div className={styles.acctType}>
                      {a.registration} · {a.currency}
                      {a.openedAt ? ` · OPENED ${formatYearMonth(a.openedAt)}` : ""}
                    </div>
                    {warnDuplicate ? (
                      <div
                        style={{ marginTop: 3, fontSize: 12, color: "var(--neg)", maxWidth: 470 }}
                      >
                        ⚠ Possibly also linked via Plaid — counting both double-counts this balance
                        in your net worth and totals. Untrack one from the ⋯ menu.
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
      ) : null}

      {canLink && (
        <div className={styles.addInstCard}>
          <SnapTradeLinkButton />
        </div>
      )}
    </>
  );
}

type Institution = Awaited<ReturnType<typeof getDashboardData>>["institutions"][number];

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
            {inst.status === "DISCONNECTED" ? (
              <>
                <span className={styles.instSubSep}>·</span>
                <span>Link this bank again to keep it up to date. Your history stays.</span>
              </>
            ) : null}
            {inst.errorCode ? (
              <>
                <span className={styles.instSubSep}>·</span>
                <span style={{ color: "var(--neg)" }}>{inst.errorCode}</span>
              </>
            ) : null}
          </div>
        </div>
        <div className={styles.instBalance}>
          <div
            className={styles.instBalanceV}
            style={{ color: inst.total < 0 ? "var(--neg)" : "var(--text)" }}
          >
            {inst.total < 0 ? "−" : ""}
            {formatMoney(Math.abs(inst.total))}
          </div>
          <div className={styles.instBalanceL}>Net</div>
        </div>
        {!isDemo && (
          <div className={styles.instActions}>
            <ItemActions itemId={inst.id} status={inst.status} />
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
                      NOT COUNTED
                    </span>
                  ) : null}
                </div>
                <div className={styles.acctType}>
                  {[account.type, account.subtype].filter(Boolean).join(" · ").toUpperCase()}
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
                style={{ color: account.currentBalance < 0 ? "var(--neg)" : "var(--text)" }}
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

function accountKind(type: string, subtype: string | null) {
  const t = (type + " " + (subtype ?? "")).toLowerCase();
  if (t.includes("credit") || t.includes("loan")) return "credit";
  if (t.includes("investment") || t.includes("retirement") || t.includes("brokerage"))
    return "investment";
  return "depository";
}
