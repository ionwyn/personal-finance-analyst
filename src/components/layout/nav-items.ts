import {
  Activity,
  ArrowLeftRight,
  CalendarClock,
  CalendarDays,
  Calculator,
  CandlestickChart,
  LayoutGrid,
  Network,
  PieChart,
  Settings,
  Sparkles,
  Target,
  TrendingUp,
  Wallet,
  type LucideIcon,
} from "lucide-react";

/** Window events the shell uses to talk across components without shared state. */
export const OPEN_PALETTE_EVENT = "command-palette:open";
export const TOGGLE_SIDEBAR_EVENT = "sidebar:toggle";

export type NavSectionLabel = "Workspace" | "Banking" | "Investing" | "Other";

export type NavEntry = {
  key: string;
  label: string;
  href: string;
  icon: LucideIcon;
  section: NavSectionLabel;
  /** Second key of the "G then <key>" navigation sequence. */
  goKey?: string;
  /** Hidden on the public demo deployment. */
  privateOnly?: boolean;
};

/**
 * Single source of truth for app navigation — the sidebar, the command palette
 * and the G-sequence shortcuts all read this, so labels and keys can't drift.
 */
export const NAV_ENTRIES: NavEntry[] = [
  {
    key: "dashboard",
    label: "Dashboard",
    href: "/app?home=1",
    icon: LayoutGrid,
    section: "Workspace",
    goKey: "d",
  },
  {
    key: "assistant",
    label: "Assistant",
    href: "/app/assistant",
    icon: Sparkles,
    section: "Workspace",
    goKey: "i",
  },
  {
    key: "calendar",
    label: "Calendar",
    href: "/app/calendar",
    icon: CalendarDays,
    section: "Workspace",
    goKey: "l",
  },
  {
    key: "accounts",
    label: "Accounts",
    href: "/app/accounts",
    icon: Wallet,
    section: "Banking",
    goKey: "a",
  },
  {
    key: "transactions",
    label: "Transactions",
    href: "/app/transactions",
    icon: ArrowLeftRight,
    section: "Banking",
    goKey: "t",
  },
  {
    key: "spending-insight",
    label: "Spending Insight",
    href: "/app/spending-insight",
    icon: PieChart,
    section: "Banking",
    goKey: "s",
  },
  {
    key: "cycles",
    label: "Pay Cycles",
    href: "/app/cycles",
    icon: CalendarClock,
    section: "Banking",
    goKey: "c",
  },
  {
    key: "budgets",
    label: "Budgets & Goals",
    href: "/app/budgets",
    icon: Target,
    section: "Banking",
    goKey: "b",
  },
  {
    key: "calculator",
    label: "Calculator",
    href: "/app/calculator",
    icon: Calculator,
    section: "Banking",
    goKey: "k",
  },
  {
    key: "portfolio",
    label: "Portfolio",
    href: "/app/portfolio",
    icon: TrendingUp,
    section: "Investing",
    goKey: "p",
  },
  {
    key: "markets",
    label: "Markets",
    href: "/app/markets",
    icon: CandlestickChart,
    section: "Investing",
    goKey: "m",
  },
  {
    key: "supply-chain",
    label: "Supply Chain",
    href: "/app/supply-chain",
    icon: Network,
    section: "Investing",
    goKey: "n",
  },
  {
    key: "sync",
    label: "Sync Health",
    href: "/app/sync",
    icon: Activity,
    section: "Other",
    goKey: "h",
  },
  {
    key: "settings",
    label: "Settings",
    href: "/app/settings",
    icon: Settings,
    section: "Other",
    goKey: ",",
    privateOnly: true,
  },
];

export function navEntriesFor(mode: "private" | "demo") {
  return NAV_ENTRIES.filter((e) => mode === "private" || !e.privateOnly);
}

/** Display form of a G-sequence, e.g. "G T". */
export function goHint(entry: NavEntry) {
  return entry.goKey ? `G ${entry.goKey.toUpperCase()}` : undefined;
}

/** True when a key event originates from a text field the user is typing in. */
export function isEditableTarget(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  if (!el) return false;
  if (el.isContentEditable) return true;
  return ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}
