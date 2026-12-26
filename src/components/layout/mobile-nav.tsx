"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import clsx from "clsx";
import { LogOut, Moon, Search, Sun } from "lucide-react";

import { useMounted } from "@/lib/use-mounted";
import { pageLabelsFor, phoneTabsFor, type NavAudience } from "./nav-items";
import styles from "./app-shell.module.scss";

const ICON = 18;

function isActive(pathname: string, href: string): boolean {
  const path = href.split("?")[0];
  if (path === "/app") return pathname === "/app";
  return pathname === path || pathname.startsWith(path + "/");
}

export function MobileTopbar({ mode }: { mode: "private" | "demo" }) {
  const pathname = usePathname() ?? "/";
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useMounted();
  const [, title] = pageLabelsFor(pathname);

  return (
    <header className={styles.mTopbar}>
      <div className={styles.mBrand}>
        <div className={styles.mBrandMark}>WYN</div>
        <div className={styles.mTitle}>{title}</div>
      </div>
      <span className={styles.mStatus} title={mode === "demo" ? "Sandbox · read-only" : "API OK"}>
        <span className={styles.mStatusDot} />
        <span className={styles.mStatusTxt}>{mode === "demo" ? "DEMO" : "OK"}</span>
      </span>
      {/* No command palette on mobile — search goes straight to the results page. */}
      <Link className={styles.mIconBtn} href="/app/search" aria-label="Search">
        <Search size={14} />
      </Link>
      {mounted ? (
        <button
          className={styles.mIconBtn}
          type="button"
          aria-label={resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
        >
          {resolvedTheme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
        </button>
      ) : (
        <button className={styles.mIconBtn} type="button" aria-label="Toggle theme" disabled>
          <Sun size={14} />
        </button>
      )}
    </header>
  );
}

export function MobileNav({ mode, isStaff }: NavAudience) {
  const pathname = usePathname() ?? "/";
  const nav = useRef<HTMLElement>(null);

  // The row scrolls sideways, so bring the open page's tab into view.
  useEffect(() => {
    const row = nav.current;
    const tab = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (row && tab) row.scrollLeft = tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2;
  }, [pathname]);

  const tabs = [
    ...phoneTabsFor({ mode, isStaff }),
    ...(mode === "demo"
      ? [{ key: "signin", label: "Sign in", href: "/signin", icon: LogOut }]
      : []),
  ];

  return (
    <nav ref={nav} className={styles.mTabs} aria-label="Primary">
      {tabs.map(({ key, label, href, icon: Icon }) => (
        <Link
          key={key}
          href={href as never}
          className={clsx(styles.mTab, isActive(pathname, href) && styles.on)}
          aria-current={isActive(pathname, href) ? "page" : undefined}
        >
          <span className={styles.mTabIc}>
            <Icon size={ICON} />
          </span>
          <span className={styles.mTabLbl}>{label}</span>
        </Link>
      ))}
    </nav>
  );
}
