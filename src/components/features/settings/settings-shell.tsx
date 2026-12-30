"use client";

import clsx from "clsx";
import { useSearchParams } from "next/navigation";

import { PlaidLinkButton } from "@/components/actions/plaid-link-button";
import { SyncAllButton } from "@/components/actions/sync-all-button";
import { useShowPicked } from "@/components/shared/use-show-picked";
import type { SecurityOverview } from "@/lib/auth/overview";
import type { CalendarSettingsData } from "@/lib/calendar/get-calendar-settings";
import type { SettingsData } from "@/lib/cycles/getSettings";
import type { NotificationOverview } from "@/lib/notifications/devices";
import type { SyncRunRow } from "@/lib/settings/getSyncRuns";

import {
  ConnectionsSection,
  type ConnectedPlace,
  type ConnectionItem,
} from "./connections-section";
import { AlertThresholdsSection } from "./alert-thresholds-section";
import { AppOfflineSection } from "./app-offline-section";
import { CalendarSettingsSection } from "./calendar-settings-section";
import { CategoriesSection } from "./categories-section";
import { DataSection } from "./data-section";
import { DisplaySection } from "./display-section";
import { IncomeSourcesSection } from "./income-sources-section";
import { NotificationsSection } from "./notifications-section";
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
    sub: "When you're paid, what counts as income, and the bills to set money aside for.",
  },
  categories: {
    title: "Categories & Rules",
    sub: "Your own categories, what counts as saving, and which payments aren't spending.",
  },
  connections: {
    title: "Connections & Sync",
    sub: "Your banks and brokerages, and when they were last updated.",
  },
  budgets: {
    title: "Budgets & Goals",
    sub: "When a budget should warn you. Set the budgets themselves on the Budgets & Goals page.",
  },
  calendar: {
    title: "Calendar",
    sub: "What shows on the calendar, which covers 3 months back and 6 months ahead.",
  },
  display: {
    title: "Display & Preferences",
    sub: "The theme, and the page the app opens on.",
  },
  notifications: {
    title: "Notifications",
    sub: "Hear about the few things that can’t wait until you open the app.",
  },
  "app-offline": {
    title: "App & Offline",
    sub: "Install the app, and keep offline copies that only your passkey opens.",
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
  brokerages: ConnectedPlace[];
};

export function SettingsShell({
  data,
  calendarSettings,
  syncRuns,
  connections,
  security,
  notifications,
  offlineOwner,
  isDemo,
  mayClose,
}: {
  data: SettingsData;
  calendarSettings: CalendarSettingsData;
  syncRuns: SyncRunRow[];
  connections: SettingsConnections;
  security: SecurityOverview;
  notifications: NotificationOverview;
  /** Who offline copies on this device would belong to, and what their passkeys belong to. */
  offlineOwner: { userId: string; passkeyDomain: string };
  isDemo: boolean;
  /** Whether this person may close the workspace. */
  mayClose: boolean;
}) {
  // The address decides, so links to another section work while this page is open.
  const requested = useSearchParams().get("s");
  const active = SETTINGS_SECTION_IDS.find((id) => id === requested) ?? "pay-cycle";

  const menu = useShowPicked<HTMLElement>(active);

  function go(id: SectionId) {
    window.history.replaceState(null, "", `/app/settings?s=${id}`);
  }

  return (
    <div className={styles.shell}>
      <aside className={styles.rail}>
        <div className={styles.railHead}>
          <h1 className={styles.railTitle}>Settings</h1>
        </div>
        <nav ref={menu} className={styles.railNav} aria-label="Settings">
          {SETTINGS_SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              className={clsx(styles.railItem, active === s.id && styles.on)}
              aria-current={active === s.id ? "page" : undefined}
              onClick={() => go(s.id)}
            >
              <span className={styles.railNum}>{s.num}</span>
              <span className={styles.railLabel}>{s.label}</span>
            </button>
          ))}
        </nav>
      </aside>

      <section className={styles.pane}>
        <div className={styles.sectionHead}>
          <div>
            <h2 className={styles.sectionTitle}>{META[active].title}</h2>
            <div className={styles.sectionSub}>{META[active].sub}</div>
          </div>
          {active === "connections" && !isDemo ? (
            <div className={styles.sectionActions}>
              <SyncAllButton
                items={connections.items.map((i) => ({ id: i.id, status: i.status }))}
                hasSnaptrade={connections.brokerages.length > 0}
              />
              <PlaidLinkButton />
            </div>
          ) : null}
        </div>

        {active === "pay-cycle" ? (
          <div className={styles.stack}>
            <PayCycleSection settings={data.settings} today={data.today} />
            <IncomeSourcesSection sources={data.incomeSources} />
            <RecurringExpensesSection expenses={data.recurringExpenses} />
          </div>
        ) : null}

        {active === "categories" ? (
          <div className={styles.stack}>
            <CategoriesSection categories={data.categories} rules={data.categoryRules} />
            <SavingsDestinationsSection destinations={data.savingsDestinations} />
            <SettlementPatternsSection patterns={data.settlementPatterns} />
          </div>
        ) : null}

        {active === "connections" ? (
          <ConnectionsSection
            items={connections.items}
            brokerages={connections.brokerages}
            syncRuns={syncRuns}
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
        {active === "notifications" ? (
          <NotificationsSection userId={offlineOwner.userId} {...notifications} />
        ) : null}
        {active === "app-offline" ? <AppOfflineSection owner={offlineOwner} /> : null}
        {active === "security" ? <SecuritySection {...security} /> : null}
        {active === "data" ? <DataSection mayClose={mayClose} isDemo={isDemo} /> : null}
      </section>
    </div>
  );
}
