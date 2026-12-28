import { Sidebar, type SidebarUser } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";
import { MobileNav, MobileTopbar } from "@/components/layout/mobile-nav";
import { CommandPalette } from "@/components/layout/command-palette";
import type { SyncTargets } from "@/lib/sync/health";

import styles from "./app-shell.module.scss";

export type AppShellMode = "private" | "demo";

export function AppShell({
  children,
  mode,
  isStaff = false,
  user,
  syncTargets,
}: {
  children: React.ReactNode;
  mode: AppShellMode;
  isStaff?: boolean;
  user?: SidebarUser;
  syncTargets?: SyncTargets;
}) {
  return (
    <div className={styles.app}>
      <a className={styles.skipLink} href="#content">
        Skip to content
      </a>
      <Sidebar mode={mode} isStaff={isStaff} user={user} />
      <main className={styles.main}>
        <Topbar mode={mode} />
        <MobileTopbar mode={mode} />
        <div id="content" tabIndex={-1} className={styles.content}>
          {children}
        </div>
        <MobileNav mode={mode} isStaff={isStaff} user={user} />
      </main>
      <CommandPalette mode={mode} isStaff={isStaff} syncTargets={syncTargets} />
    </div>
  );
}
