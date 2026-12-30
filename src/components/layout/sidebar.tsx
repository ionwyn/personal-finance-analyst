"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { ChevronLeft, ChevronRight, LogOut } from "lucide-react";

import { useMessages } from "@/components/actions/messages";
import { Logo } from "@/components/shared/logo";
import { signOut } from "@/lib/auth/client";
import { useMounted } from "@/lib/use-mounted";

import {
  TOGGLE_SIDEBAR_EVENT,
  goHint,
  isOpenPage,
  navEntriesFor,
  type NavAudience,
  type NavEntry,
  type NavSectionLabel,
} from "./nav-items";
import { useGoShortcuts } from "./use-go-shortcuts";
import styles from "./app-shell.module.scss";

const COLLAPSED_KEY = "sidebar-collapsed";
const COLLAPSED_W = "48px";

export type SidebarUser = {
  name?: string | null;
  email?: string | null;
  handle?: string | null;
};

export const initialsOf = (user: SidebarUser) =>
  (user.name ?? user.email ?? "")
    .split(/[\s@]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("") || "—";

type NavItem = {
  key: string;
  label: string;
  href: string;
  icon: React.ReactNode;
  kbd?: string;
};

const ICON_SIZE = 14;

type NavSection = {
  label: string;
  items: NavItem[];
};

export function Sidebar({ mode, isStaff, user }: NavAudience & { user?: SidebarUser }) {
  const pathname = usePathname() ?? "/";
  const { say } = useMessages();
  const mounted = useMounted();
  // Lazily read the stored preference so a returning user's choice is known on
  // the client without an extra render. It is only *applied* once mounted (via
  // `collapsedView` below), so the server and first client render always agree
  // and there is no hydration mismatch.
  const [collapsed, setCollapsed] = useState(
    () => typeof window !== "undefined" && localStorage.getItem(COLLAPSED_KEY) === "1"
  );
  const collapsedView = mounted && collapsed;

  useEffect(() => {
    if (!mounted) return;
    document.documentElement.style.setProperty("--sidebar-w", collapsed ? COLLAPSED_W : "");
    localStorage.setItem(COLLAPSED_KEY, collapsed ? "1" : "0");
  }, [mounted, collapsed]);

  useEffect(() => {
    const toggle = () => setCollapsed((c) => !c);
    window.addEventListener(TOGGLE_SIDEBAR_EVENT, toggle);
    return () => window.removeEventListener(TOGGLE_SIDEBAR_EVENT, toggle);
  }, []);

  const showsKeys = useGoShortcuts({ mode, isStaff });

  const toItem = (entry: NavEntry): NavItem => {
    const Icon = entry.icon;
    return {
      key: entry.key,
      label: entry.label,
      href: entry.href,
      icon: <Icon size={ICON_SIZE} />,
      kbd: goHint(entry),
    };
  };

  const entries = navEntriesFor({ mode, isStaff });
  const itemsIn = (section: NavSectionLabel) =>
    entries.filter((e) => e.section === section).map(toItem);

  const sections: NavSection[] = (["Workspace", "Banking", "Investing"] as const).map((label) => ({
    label,
    items: itemsIn(label),
  }));

  const secondary: NavItem[] = [
    ...itemsIn("Other"),
    ...(mode === "demo"
      ? [{ key: "signin", label: "Sign in", href: "/signin", icon: <LogOut size={ICON_SIZE} /> }]
      : []),
  ];

  const renderItem = (item: NavItem) => (
    <Link
      key={item.key}
      className={clsx(styles.navItem, isOpenPage(pathname, item.href) && styles.active)}
      href={item.href as never}
      title={item.label}
      aria-current={isOpenPage(pathname, item.href) ? "page" : undefined}
    >
      <span className={styles.navIcon}>{item.icon}</span>
      <span className={styles.navLabel}>{item.label}</span>
      {!collapsedView && item.kbd ? <span className={styles.navKbd}>{item.kbd}</span> : null}
    </Link>
  );

  return (
    <aside
      className={clsx(
        styles.sidebar,
        collapsedView && styles.collapsed,
        showsKeys && styles.showsKeys
      )}
    >
      <div className={styles.brand}>
        <Logo size={26} className={styles.brandMark} />
        <div className={styles.brandName}>WYN Financial</div>
        <button
          className={styles.collapseBtn}
          onClick={() => setCollapsed((c) => !c)}
          type="button"
          aria-label={collapsedView ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsedView ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsedView ? <ChevronRight size={12} /> : <ChevronLeft size={12} />}
        </button>
      </div>

      <nav className={styles.nav}>
        {sections.map((section, i) => (
          <div key={section.label}>
            {i === 2 && <div className={styles.navDivider} />}
            <div className={styles.navSection}>{section.label}</div>
            {section.items.map(renderItem)}
          </div>
        ))}

        <div className={styles.navSpacer} />

        <div className={styles.navSection}>Other</div>
        {secondary.map(renderItem)}
      </nav>

      {mode === "private" && user ? (
        <div className={styles.sidebarFooter}>
          <div className={styles.avatar}>{initialsOf(user)}</div>
          <div className={styles.userMeta}>
            <div className={styles.userName}>{user.name ?? "User"}</div>
            <div className={styles.userHandle}>{user.handle ?? user.email ?? ""}</div>
          </div>
          <button
            className={styles.signout}
            onClick={() => signOut().catch((error: Error) => say(error.message))}
            type="button"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut size={12} />
          </button>
        </div>
      ) : (
        <div className={styles.sidebarFooter}>
          <div className={styles.avatar}>DM</div>
          <div className={styles.userMeta}>
            <div className={styles.userName}>Demo viewer</div>
            <div className={styles.userHandle}>read-only</div>
          </div>
        </div>
      )}
    </aside>
  );
}
