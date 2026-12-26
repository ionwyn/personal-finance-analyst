"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import clsx from "clsx";
import {
  ArrowLeftRight,
  CornerDownLeft,
  PanelLeft,
  RefreshCcw,
  Search,
  SlidersHorizontal,
  Store,
  SunMoon,
} from "lucide-react";

import { SETTINGS_SECTIONS, settingsSectionHref } from "@/components/features/settings/sections";
import { formatMoney, formatPlaidDate } from "@/lib/format";
import { isModShortcut, useModKeyLabel } from "@/lib/platform";
import { MIN_QUERY_LENGTH, searchResultsHref, type GlobalSearchResult } from "@/lib/search/shared";
import type { SyncTargets } from "@/lib/sync/health";
import { track } from "@/lib/telemetry/client";

import {
  OPEN_PALETTE_EVENT,
  TOGGLE_SIDEBAR_EVENT,
  goHint,
  navEntriesFor,
  type NavAudience,
} from "./nav-items";
import styles from "./command-palette.module.scss";

// Matches the `sm` breakpoint: below it the mobile shell is active and the
// palette is unavailable.
const DESKTOP_QUERY = "(min-width: 761px)";
const SEARCH_DEBOUNCE_MS = 150;

type PaletteItem = {
  id: string;
  group: string;
  label: string;
  icon: React.ReactNode;
  hint?: string;
  meta?: React.ReactNode;
  keywords?: string;
  run: () => void | Promise<void>;
};

function matches(item: { label: string; keywords?: string }, q: string) {
  const hay = `${item.label} ${item.keywords ?? ""}`.toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => hay.includes(word));
}

export function CommandPalette({
  mode,
  isStaff,
  syncTargets,
}: NavAudience & { syncTargets?: SyncTargets }) {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const modKey = useModKeyLabel();

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [results, setResults] = useState<GlobalSearchResult | null>(null);
  const [searching, setSearching] = useState(false);
  const [syncStatus, setSyncStatus] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const show = useCallback(() => {
    if (!window.matchMedia(DESKTOP_QUERY).matches) return;
    setSyncStatus(null);
    setOpen(true);
    track("palette_opened", {});
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
    setResults(null);
    setActive(0);
  }, []);

  // Global open/close: Ctrl+K (Windows/Linux) or ⌘K (Mac), plus the topbar button.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isModShortcut(e, "k")) return;
      e.preventDefault();
      if (open) close();
      else show();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_PALETTE_EVENT, show);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_PALETTE_EVENT, show);
    };
  }, [open, show, close]);

  // Shrinking into the mobile layout dismisses the palette.
  useEffect(() => {
    if (!open) return;
    const mql = window.matchMedia(DESKTOP_QUERY);
    const onChange = () => {
      if (!mql.matches) close();
    };
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, [open, close]);

  // Focus the input on open and hand focus back to wherever it was on close.
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    inputRef.current?.focus();
    return () => previous?.focus?.();
  }, [open]);

  // Debounced data search; aborts in-flight requests as the query changes.
  const trimmed = query.trim();
  useEffect(() => {
    if (!open || trimmed.length < MIN_QUERY_LENGTH) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
        });
        if (res.ok) setResults((await res.json()) as GlobalSearchResult);
      } catch {
        // aborted or offline — keep the previous results
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [open, trimmed]);

  const go = useCallback(
    (href: string) => {
      close();
      router.push(href as never);
    },
    [close, router]
  );

  const syncAll = useCallback(async () => {
    if (!syncTargets) return;
    // ERROR items need re-auth first; syncing them would just fail again.
    const items = syncTargets.items.filter((i) => i.status !== "ERROR");
    setSyncStatus("Syncing…");
    const fetches = items.map((i) => fetch(`/api/plaid/items/${i.id}/sync`, { method: "POST" }));
    if (syncTargets.hasSnaptrade) fetches.push(fetch("/api/snaptrade/sync", { method: "POST" }));
    const settled = await Promise.allSettled(fetches);
    const failed = settled.filter((s) => s.status === "rejected" || !s.value.ok).length;
    setSyncStatus(
      failed
        ? `Sync finished · ${failed} of ${settled.length} failed`
        : `Sync finished · ${settled.length} connection${settled.length === 1 ? "" : "s"}`
    );
    router.refresh();
  }, [syncTargets, router]);

  const commands = useMemo<PaletteItem[]>(() => {
    const nav: PaletteItem[] = navEntriesFor({ mode, isStaff }).map((entry) => {
      const Icon = entry.icon;
      return {
        id: `nav:${entry.key}`,
        group: "Go to",
        label: entry.label,
        icon: <Icon size={14} />,
        hint: goHint(entry),
        keywords: `page navigate ${entry.section}`,
        run: () => go(entry.href),
      };
    });

    const settings: PaletteItem[] =
      mode === "private"
        ? SETTINGS_SECTIONS.map((s) => ({
            id: `settings:${s.id}`,
            group: "Settings",
            label: `Settings: ${s.label}`,
            icon: <SlidersHorizontal size={14} />,
            keywords: "preferences configure",
            run: () => go(settingsSectionHref(s.id)),
          }))
        : [];

    const actions: PaletteItem[] = [
      {
        id: "action:theme",
        group: "Actions",
        label: resolvedTheme === "dark" ? "Switch to light theme" : "Switch to dark theme",
        icon: <SunMoon size={14} />,
        keywords: "theme dark light mode appearance toggle",
        run: () => {
          setTheme(resolvedTheme === "dark" ? "light" : "dark");
          close();
        },
      },
      {
        id: "action:sidebar",
        group: "Actions",
        label: "Toggle sidebar",
        icon: <PanelLeft size={14} />,
        keywords: "collapse expand navigation",
        run: () => {
          window.dispatchEvent(new Event(TOGGLE_SIDEBAR_EVENT));
          close();
        },
      },
    ];

    const hasTargets = Boolean(
      syncTargets && (syncTargets.items.length || syncTargets.hasSnaptrade)
    );
    if (mode === "private" && hasTargets) {
      actions.push({
        id: "action:sync",
        group: "Actions",
        label: "Sync all accounts",
        icon: <RefreshCcw size={14} />,
        keywords: "refresh plaid snaptrade update",
        run: syncAll,
      });
    }

    return [...actions, ...nav, ...settings];
  }, [mode, isStaff, resolvedTheme, setTheme, close, go, syncAll, syncTargets]);

  const items = useMemo<PaletteItem[]>(() => {
    if (!trimmed) return commands;

    const matchedCommands = commands.filter((c) => matches(c, trimmed)).slice(0, 6);
    if (trimmed.length < MIN_QUERY_LENGTH || !results || results.query !== trimmed) {
      return matchedCommands;
    }

    const merchants: PaletteItem[] = results.merchants.map((m) => ({
      id: `merchant:${m.name}`,
      group: "Merchants",
      label: m.name,
      icon: <Store size={14} />,
      meta: (
        <>
          {m.count} txn{m.count === 1 ? "" : "s"} · {formatMoney(Math.abs(m.net))}{" "}
          {m.net >= 0 ? "out" : "in"}
        </>
      ),
      run: () => go(m.href),
    }));

    const transactions: PaletteItem[] = results.transactions.map((t) => ({
      id: `txn:${t.id}`,
      group: "Transactions",
      label: t.name,
      icon: <ArrowLeftRight size={14} />,
      meta: (
        <>
          <span>{formatPlaidDate(t.date)}</span>
          <span className={clsx(styles.amount, t.amount < 0 && styles.pos)}>
            {formatMoney(-t.amount, { sign: true })}
          </span>
        </>
      ),
      run: () => go(t.href),
    }));

    const seeAll: PaletteItem[] =
      results.transactionTotal > 0 || results.merchants.length > 0
        ? [
            {
              id: "search:all",
              group: "Search",
              label: `See all results for “${trimmed}”`,
              icon: <Search size={14} />,
              meta: <>{results.transactionTotal} transactions</>,
              run: () => go(searchResultsHref(trimmed)),
            },
          ]
        : [];

    return [...matchedCommands, ...merchants, ...transactions, ...seeAll];
  }, [commands, results, trimmed, go]);

  const activeIndex = Math.min(active, Math.max(items.length - 1, 0));

  // Keep the highlighted row visible while arrowing through a long list.
  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  if (!open) return null;

  const onInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const down = e.key === "ArrowDown" || (e.ctrlKey && e.key === "n");
    const up = e.key === "ArrowUp" || (e.ctrlKey && e.key === "p");
    if (down || up) {
      e.preventDefault();
      if (!items.length) return;
      setActive((activeIndex + (down ? 1 : -1) + items.length) % items.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      void items[activeIndex]?.run();
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  };

  const showSearching = searching && trimmed.length >= MIN_QUERY_LENGTH;
  const noResults =
    trimmed.length >= MIN_QUERY_LENGTH && !searching && results?.query === trimmed && !items.length;

  let lastGroup = "";

  return (
    <div className={styles.overlay} onMouseDown={close}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className={styles.inputRow}>
          <Search size={14} className={styles.inputIcon} />
          <input
            ref={inputRef}
            className={styles.input}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onInputKeyDown}
            placeholder="Search transactions, merchants, pages, actions…"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-list"
            aria-activedescendant={items[activeIndex] ? `cp-${activeIndex}` : undefined}
            aria-autocomplete="list"
            spellCheck={false}
            autoComplete="off"
          />
          {showSearching ? <span className={styles.searching}>Searching…</span> : null}
          <kbd className={styles.kbd}>Esc</kbd>
        </div>

        <div ref={listRef} id="command-palette-list" role="listbox" className={styles.list}>
          {items.map((item, i) => {
            const header = item.group !== lastGroup ? item.group : null;
            lastGroup = item.group;
            return (
              <div key={item.id} role="presentation">
                {header ? <div className={styles.group}>{header}</div> : null}
                <div
                  id={`cp-${i}`}
                  data-index={i}
                  role="option"
                  aria-selected={i === activeIndex}
                  className={clsx(styles.item, i === activeIndex && styles.active)}
                  onMouseMove={() => i !== activeIndex && setActive(i)}
                  onClick={() => void item.run()}
                >
                  <span className={styles.itemIcon}>{item.icon}</span>
                  <span className={styles.itemLabel}>{item.label}</span>
                  {item.meta ? <span className={styles.itemMeta}>{item.meta}</span> : null}
                  {item.hint ? <kbd className={styles.kbd}>{item.hint}</kbd> : null}
                  {i === activeIndex ? (
                    <CornerDownLeft size={12} className={styles.enterIcon} aria-hidden />
                  ) : null}
                </div>
              </div>
            );
          })}
          {noResults ? <div className={styles.empty}>No matches for “{trimmed}”.</div> : null}
        </div>

        <div className={styles.footer}>
          <span>
            <kbd className={styles.kbd}>↑</kbd>
            <kbd className={styles.kbd}>↓</kbd> navigate
          </span>
          <span>
            <kbd className={styles.kbd}>↵</kbd> open
          </span>
          <span>
            <kbd className={styles.kbd}>G</kbd> then a key to jump
          </span>
          <span className={styles.footerSpacer} />
          {syncStatus ? <span className={styles.status}>{syncStatus}</span> : null}
          {modKey ? (
            <span>
              <kbd className={styles.kbd}>{modKey === "⌘" ? "⌘K" : "Ctrl K"}</kbd> toggle
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
