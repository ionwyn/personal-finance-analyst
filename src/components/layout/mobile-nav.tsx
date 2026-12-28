"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import clsx from "clsx";
import { LogIn, LogOut, Menu, Moon, Search, Sun, X } from "lucide-react";

import { useMessages } from "@/components/actions/messages";
import { Logo } from "@/components/shared/logo";
import { signOut } from "@/lib/auth/client";
import { useMounted } from "@/lib/use-mounted";
import { isOpenPage, pageLabelsFor, phoneNavFor, type NavAudience } from "./nav-items";
import { initialsOf, type SidebarUser } from "./sidebar";
import styles from "./app-shell.module.scss";

const ICON = 18;

export function MobileTopbar({ mode }: { mode: "private" | "demo" }) {
  const pathname = usePathname() ?? "/";
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useMounted();
  const [, title] = pageLabelsFor(pathname);

  return (
    <header className={styles.mTopbar}>
      <div className={styles.mBrand}>
        <Logo size={26} />
        <div className={styles.mTitle}>{title}</div>
      </div>
      {mode === "demo" ? (
        <span className={styles.mStatus} title="Sample data">
          <span className={styles.mStatusDot} />
          <span className={styles.mStatusTxt}>DEMO</span>
        </span>
      ) : null}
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

/** The bar at the bottom of a phone. Pages that don't fit are one tap away, behind "More". */
export function MobileNav({ mode, isStaff, user }: NavAudience & { user?: SidebarUser }) {
  const { say } = useMessages();
  const pathname = usePathname() ?? "/";
  const menu = useRef<HTMLDialogElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const { bar, more } = phoneNavFor({ mode, isStaff });
  const isInBar = bar.some(({ href }) => isOpenPage(pathname, href));
  const close = () => menu.current?.close();

  return (
    <>
      <nav className={styles.mTabs} aria-label="Primary">
        {bar.map(({ key, label, href, icon: Icon }) => (
          <Link
            key={key}
            href={href as never}
            className={clsx(styles.mTab, isOpenPage(pathname, href) && styles.on)}
            aria-current={isOpenPage(pathname, href) ? "page" : undefined}
          >
            <Icon size={ICON} aria-hidden />
            {label}
          </Link>
        ))}
        <button
          type="button"
          className={clsx(styles.mTab, !isInBar && styles.on)}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          data-track="menu.more"
          onClick={() => {
            menu.current?.showModal();
            setIsOpen(true);
          }}
        >
          <Menu size={ICON} aria-hidden />
          More
        </button>
      </nav>

      {/* Outside the panel is the dialog itself, so a tap there closes it. */}
      <dialog
        ref={menu}
        className={styles.mMenu}
        aria-label="All pages"
        onClose={() => setIsOpen(false)}
        onClick={(event) => event.target === event.currentTarget && close()}
      >
        <div className={styles.mMenuPanel}>
          <button type="button" className={styles.mMenuClose} aria-label="Close" onClick={close}>
            <X size={ICON} />
          </button>
          {more.map((section) => (
            <section key={section.label}>
              <h2 className={styles.mMenuLabel}>{section.label}</h2>
              <div className={styles.mMenuGrid}>
                {section.entries.map(({ key, label, href, icon: Icon }) => (
                  <Link
                    key={key}
                    href={href as never}
                    className={clsx(styles.mMenuItem, isOpenPage(pathname, href) && styles.on)}
                    aria-current={isOpenPage(pathname, href) ? "page" : undefined}
                    onClick={close}
                  >
                    <Icon size={ICON} aria-hidden />
                    {label}
                  </Link>
                ))}
              </div>
            </section>
          ))}
          <div className={styles.mMenuUser}>
            <div className={styles.avatar}>{user ? initialsOf(user) : "DM"}</div>
            <div className={styles.userMeta}>
              <div className={styles.userName}>{user ? (user.name ?? "User") : "Demo viewer"}</div>
              <div className={styles.userHandle}>
                {user ? (user.handle ?? user.email) : "read-only"}
              </div>
            </div>
            {user ? (
              <button
                type="button"
                className={styles.mMenuLeave}
                onClick={() =>
                  signOut().catch((error: Error) => {
                    // The open menu would cover the message.
                    close();
                    say(error.message);
                  })
                }
              >
                <LogOut size={14} aria-hidden /> Sign out
              </button>
            ) : (
              <Link className={styles.mMenuLeave} href="/signin">
                <LogIn size={14} aria-hidden /> Sign in
              </Link>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}
