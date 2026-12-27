import {
  Activity,
  ArrowLeftRight,
  BookOpen,
  Calculator,
  CalendarClock,
  CalendarDays,
  CalendarHeart,
  CandlestickChart,
  LayoutGrid,
  LineChart,
  Network,
  NotebookPen,
  PieChart,
  Settings,
  ShieldCheck,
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
  /** Shown only to people with a role that opens /admin. */
  staffOnly?: boolean;
};

/** Who the menu is for. */
export type NavAudience = { mode: "private" | "demo"; isStaff?: boolean };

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
    key: "recap",
    label: "Monthly Recap",
    href: "/app/recap",
    icon: CalendarHeart,
    section: "Banking",
    goKey: "r",
  },
  {
    key: "plan",
    label: "Planning",
    href: "/app/plan",
    icon: LineChart,
    section: "Banking",
    goKey: "f",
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
    key: "habits",
    label: "Habits",
    href: "/app/habits",
    icon: NotebookPen,
    section: "Investing",
    goKey: "j",
    privateOnly: true,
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
  {
    key: "admin",
    label: "Admin",
    href: "/admin",
    icon: ShieldCheck,
    section: "Other",
    privateOnly: true,
    staffOnly: true,
  },
  {
    key: "docs",
    label: "Docs",
    href: "/docs",
    icon: BookOpen,
    section: "Other",
    goKey: "u",
  },
];

export function navEntriesFor({ mode, isStaff = false }: NavAudience) {
  return NAV_ENTRIES.filter(
    (e) => (mode === "private" || !e.privateOnly) && (isStaff || !e.staffOnly)
  );
}

// Every page in the navigation names itself; these are the ones that aren't there.
const PAGE_LABELS: Record<string, [string, string]> = {
  ...Object.fromEntries(
    NAV_ENTRIES.map((entry): [string, [string, string]] => [
      entry.href.split("?")[0],
      ["Workspace", entry.label],
    ])
  ),
  "/app/search": ["Workspace", "Search"],
  "/demo": ["Public", "Demo (read-only)"],
};

/** The section and name of the page at a path, including its sub-pages. */
export function pageLabelsFor(pathname: string): [string, string] {
  if (PAGE_LABELS[pathname]) return PAGE_LABELS[pathname];
  for (const key of Object.keys(PAGE_LABELS).sort((a, b) => b.length - a.length)) {
    if (pathname.startsWith(key + "/")) return PAGE_LABELS[key];
  }
  return ["Workspace", "Dashboard"];
}

// Phones: most-used first, with names short enough for a tab. A page missing here
// still shows up, at the end and under its full name.
const PHONE_TABS: [key: string, label: string][] = [
  ["dashboard", "Home"],
  ["accounts", "Accounts"],
  ["transactions", "Activity"],
  ["spending-insight", "Insight"],
  ["plan", "Plan"],
  ["portfolio", "Investing"],
  ["assistant", "Ask"],
  ["recap", "Recap"],
  ["markets", "Markets"],
  ["cycles", "Payday"],
  ["budgets", "Budgets"],
  ["calendar", "Calendar"],
  ["calculator", "Calculator"],
  ["supply-chain", "Suppliers"],
  ["habits", "Habits"],
  ["sync", "Sync"],
  ["docs", "Docs"],
];

export function phoneTabsFor(audience: NavAudience) {
  const order = new Map(PHONE_TABS.map(([key], index) => [key, index]));
  const labels = new Map(PHONE_TABS);
  const place = (entry: NavEntry) => order.get(entry.key) ?? PHONE_TABS.length;
  return navEntriesFor(audience)
    .sort((a, b) => place(a) - place(b))
    .map((entry) => ({ ...entry, label: labels.get(entry.key) ?? entry.label }));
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
