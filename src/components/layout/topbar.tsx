"use client";

import { usePathname } from "next/navigation";
import { Moon, Search, Sun } from "lucide-react";
import { useTheme } from "next-themes";

import { useModKeyLabel } from "@/lib/platform";
import { useMounted } from "@/lib/use-mounted";

import { OPEN_PALETTE_EVENT, pageLabelsFor } from "./nav-items";
import styles from "./app-shell.module.scss";

export function Topbar({ mode }: { mode: "private" | "demo" }) {
  const pathname = usePathname() ?? "/";
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useMounted();
  const modKey = useModKeyLabel();

  const [section, page] = pageLabelsFor(pathname);

  return (
    <header className={styles.topbar}>
      <div className={styles.crumbs}>
        <span>{section}</span>
        <span className={styles.crumbsSep}>/</span>
        <span className={styles.crumbsCur}>{page}</span>
      </div>
      <div className={styles.topbarSpacer} />
      <div className={styles.topbarStatus}>
        {mode === "demo" ? (
          <span className={styles.live}>
            <i className={styles.liveDot} />
            Demo · sample data
          </span>
        ) : null}
      </div>
      {mounted ? (
        <button
          className={styles.topbarBtn}
          type="button"
          aria-label={resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
        >
          {resolvedTheme === "dark" ? <Sun size={13} /> : <Moon size={13} />}
        </button>
      ) : (
        <button className={styles.topbarBtn} type="button" aria-label="Toggle theme" disabled>
          <Sun size={13} />
        </button>
      )}
      <button
        className={styles.topbarBtn}
        type="button"
        aria-label="Open command palette"
        aria-keyshortcuts={modKey === "⌘" ? "Meta+K" : "Control+K"}
        title="Search and commands"
        onClick={() => window.dispatchEvent(new Event(OPEN_PALETTE_EVENT))}
      >
        <Search size={11} />
        {modKey ? <span>{modKey === "⌘" ? "⌘K" : "Ctrl K"}</span> : null}
      </button>
    </header>
  );
}
