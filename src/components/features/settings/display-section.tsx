"use client";

import clsx from "clsx";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useState } from "react";

import { Logo } from "@/components/shared/logo";
import { Panel } from "@/components/ui";
import type { SettingsData } from "@/lib/cycles/getSettings";
import { LANDING_OPTIONS } from "@/lib/settings/landing";
import { useMounted } from "@/lib/use-mounted";

import { ErrorLine, INPUT_STYLE, postJSON } from "./settings-form";
import styles from "./settings.module.scss";

const SELECT_STYLE = { ...INPUT_STYLE, width: 200 } as const;

const THEMES = [
  { value: "system", label: "Follow my device", hint: "Light or dark, as your device is" },
  { value: "dark", label: "Dark", hint: "Always dark" },
  { value: "light", label: "Light", hint: "Always light" },
] as const;

/** A small dashboard. It's drawn with the theme's own colours, so it always looks like the app. */
function ThemePreview({ theme, half = false }: { theme: "dark" | "light"; half?: boolean }) {
  return (
    <div className={clsx(styles.themePreview, half && styles.half)} data-theme={theme}>
      <div className={styles.themePvBar}>
        <Logo size={16} />
        <i />
      </div>
      <div className={styles.themePvNum}>$54,263</div>
      <div className={styles.themePvChart}>
        {[38, 52, 45, 64, 58, 82].map((height) => (
          <i key={height} style={{ height: `${height}%` }} />
        ))}
      </div>
    </div>
  );
}

function Row({
  title,
  desc,
  children,
}: {
  title: string;
  desc?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={styles.row}>
      <div className={styles.rowLabel}>
        <div className={styles.rowTitle}>{title}</div>
        {desc ? <div className={styles.rowDesc}>{desc}</div> : null}
      </div>
      <div className={styles.rowControl}>{children}</div>
    </div>
  );
}

export function DisplaySection({ settings }: { settings: SettingsData["settings"] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [landing, setLanding] = useState(settings.defaultLanding ?? "dashboard");

  const { theme, setTheme } = useTheme();
  const mounted = useMounted();

  async function saveLanding(next: string) {
    setLanding(next);
    setBusy(true);
    setError(null);
    try {
      await postJSON("/api/settings/user-settings", "PATCH", { defaultLanding: next });
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save preference.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.stack}>
      <Panel title="Theme">
        <div className={styles.themeGrid}>
          {THEMES.map((t) => {
            const active = mounted && theme === t.value;
            return (
              <button
                key={t.value}
                type="button"
                className={clsx(styles.themeCard, active && styles.on)}
                aria-pressed={active}
                data-track="theme.change"
                onClick={() => setTheme(t.value)}
              >
                <div className={styles.themePicture} aria-hidden="true">
                  <ThemePreview theme={t.value === "light" ? "light" : "dark"} />
                  {t.value === "system" ? <ThemePreview theme="light" half /> : null}
                </div>
                <div className={styles.themeInfo}>
                  <div className={styles.themeName}>{t.label}</div>
                  <div className={styles.themeHint}>{t.hint}</div>
                </div>
              </button>
            );
          })}
        </div>
      </Panel>

      <Panel title="Opening page">
        <Row title="Start on" desc="The page you see first after signing in.">
          <select
            aria-label="Page to open first"
            value={landing}
            disabled={busy}
            onChange={(e) => saveLanding(e.target.value)}
            style={SELECT_STYLE}
          >
            {LANDING_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <ErrorLine error={error} />
        </Row>
      </Panel>
    </div>
  );
}
