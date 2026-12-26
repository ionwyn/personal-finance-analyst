"use client";

import clsx from "clsx";
import { useSearchParams } from "next/navigation";

import { PlaidLinkButton } from "@/components/actions/plaid-link-button";
import { SyncAllButton } from "@/components/actions/sync-all-button";
import type { SecurityOverview } from "@/lib/auth/overview";
import type { CalendarSettingsData } from "@/lib/calendar/get-calendar-settings";
import type { SettingsData } from "@/lib/cycles/getSettings";
import type { SyncRunRow } from "@/lib/settings/getSyncRuns";

import {
  ConnectionsSection,
  type ConnectionItem,
  type ConnectionSnapTrade,
} from "./connections-section";
import { AlertThresholdsSection } from "./alert-thresholds-section";
import { AppOfflineSection } from "./app-offline-section";
import { CalendarSettingsSection } from "./calendar-settings-section";
import { DataSection } from "./data-section";
import type { AccountKind } from "./delete-account";
import { DisplaySection } from "./display-section";
import { IncomeSourcesSection } from "./income-sources-section";
import { PayCycleSection } from "./pay-cycle-section";
import { RecurringExpensesSection } from "./recurring-expenses-section";
import { SavingsDestinationsSection } from "./savings-destinations-section";
import { SecuritySection } from "./security-section";
import { SettlementPatternsSection } from "./settlement-patterns-section";
import { SETTINGS_SECTIONS, SETTINGS_SECTION_IDS, type SectionId } from "./sections";
import styles from "./settings.module.scss";

export type { SectionId };

const META: Record<SectionId, { title: string; sub: string }> = {
  "pay-cycle": {
    title: "Pay Cycle",
    sub: "Cadence drives budgets, allocations and the pay-cycle views. Recurring commitments accrue across cycles.",
  },
  categories: {
    title: "Categories & Rules",
    sub: "Pattern-based classification: savings destinations and settlement patterns reclassify matching transactions automatically.",
  },
  connections: {
    title: "Connections & Sync",
    sub: "Linked banks and brokerages, the sync schedule, and a log of recent sync runs.",
  },
  budgets: {
    title: "Budgets & Goals",
    sub: "Alert thresholds for category budgets. Set the actual caps and savings goals on the Budgets & Goals page.",
  },
  calendar: {
    title: "Calendar",
    sub: "Choose which categories and items appear on the Workspace calendar. The calendar window is fixed at 3 months back and 6 months forward.",
  },
  display: {
    title: "Display & Preferences",
    sub: "How numbers, dates and the chrome render. Only the landing page is wired so far.",
  },
  "app-offline": {
    title: "App & Offline",
    sub: "Install the app, inspect service-worker status, and keep offline copies that only your passkey opens.",
  },
  security: {
    title: "Security",
    sub: "Your passkeys and recovery code, where you’re signed in, and what happened lately.",
  },
  data: {
    title: "Data & Account",
    sub: "Download your data, sign out, choose whether your usage is recorded, or delete your account.",
  },
};

export type SettingsConnections = {
  items: ConnectionItem[];
  snaptrade: ConnectionSnapTrade | null;
  hasSnaptrade: boolean;
};

export function SettingsShell({
  data,
  calendarSettings,
  syncRuns,
  connections,
  security,
  offlineOwner,
  webhookPath,
  tenantLabel,
  accountKind,
  isDemo,
}: {
  data: SettingsData;
  calendarSettings: CalendarSettingsData;
  syncRuns: SyncRunRow[];
  connections: SettingsConnections;
  security: SecurityOverview;
  /** Who offline copies on this device would belong to, and what their passkeys belong to. */
  offlineOwner: { userId: string; passkeyDomain: string };
  webhookPath: string;
  tenantLabel: string;
  accountKind: AccountKind;
  isDemo: boolean;
}) {
  // The address decides, so links to another section work while this page is open.
  const requested = useSearchParams().get("s");
  const active = SETTINGS_SECTION_IDS.find((id) => id === requested) ?? "pay-cycle";

  function go(id: SectionId) {
    window.history.replaceState(null, "", `/app/settings?s=${id}`);
  }

  return (
    <div className={styles.shell}>
      <aside className={styles.rail}>
        <div className={styles.railHead}>
          <div className={styles.railTitle}>Settings</div>
          <div className={styles.railSub}>{tenantLabel}</div>
        </div>
        <nav className={styles.railNav}>
          {SETTINGS_SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              className={clsx(styles.railItem, active === s.id && styles.on)}
              onClick={() => go(s.id)}
            >
              <span className={styles.railNum}>{s.num}</span>
              <span className={styles.railLabel}>{s.label}</span>
            </button>
          ))}
        </nav>
        <div className={styles.railFoot}>WYN Financial · Phase 1</div>
      </aside>

      <section className={styles.pane}>
        <div className={styles.sectionHead}>
          <div>
            <div className={styles.sectionTitle}>{META[active].title}</div>
            <div className={styles.sectionSub}>{META[active].sub}</div>
          </div>
          {active === "connections" && !isDemo ? (
            <div className={styles.sectionActions}>
              <SyncAllButton
                items={connections.items.map((i) => ({ id: i.id, status: i.status }))}
                hasSnaptrade={connections.hasSnaptrade}
              />
              <PlaidLinkButton />
            </div>
          ) : null}
        </div>

        {active === "pay-cycle" ? (
          <div className={styles.stack}>
            <PayCycleSection settings={data.settings} />
            <IncomeSourcesSection sources={data.incomeSources} />
            <RecurringExpensesSection expenses={data.recurringExpenses} />
          </div>
        ) : null}

        {active === "categories" ? (
          <div className={styles.stack}>
            <SavingsDestinationsSection destinations={data.savingsDestinations} />
            <SettlementPatternsSection patterns={data.settlementPatterns} />
            <div className={styles.placeholder}>
              <div className={styles.placeholderTag}>Phase 2</div>
              <div className={styles.placeholderTitle}>Custom categories & auto-rules</div>
              <div className={styles.placeholderText}>
                Categories currently come from Plaid&apos;s taxonomy. A user-defined category system
                was removed previously in favour of this — re-introducing custom categories,
                per-merchant rules and manual overrides is a Phase 2 decision pending review.
              </div>
            </div>
          </div>
        ) : null}

        {active === "connections" ? (
          <ConnectionsSection
            items={connections.items}
            snaptrade={connections.snaptrade}
            syncRuns={syncRuns}
            webhookPath={webhookPath}
            isDemo={isDemo}
          />
        ) : null}

        {active === "budgets" ? (
          <div className={styles.stack}>
            <AlertThresholdsSection settings={data.settings} />
          </div>
        ) : null}

        {active === "calendar" ? <CalendarSettingsSection data={calendarSettings} /> : null}
        {active === "display" ? <DisplaySection settings={data.settings} /> : null}
        {active === "app-offline" ? <AppOfflineSection owner={offlineOwner} /> : null}
        {active === "security" ? <SecuritySection {...security} /> : null}
        {active === "data" ? (
          <DataSection tenantLabel={tenantLabel} accountKind={accountKind} isDemo={isDemo} />
        ) : null}
      </section>
    </div>
  );
}
