"use client";

import clsx from "clsx";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useState } from "react";

import { Panel } from "@/components/ui";
import type { SettingsData } from "@/lib/cycles/getSettings";
import { LANDING_OPTIONS } from "@/lib/settings/landing";
import { useMounted } from "@/lib/use-mounted";

import { ErrorLine, INPUT_STYLE, postJSON } from "./settings-form";
import styles from "./settings.module.scss";

const SELECT_STYLE = { ...INPUT_STYLE, width: 200, fontFamily: "var(--font-sans)" } as const;

const THEMES = [
  {
    value: "dark",
    label: "Dark",
    hint: "Always dark",
    bg: "#0a0a0b",
    fg: "#e8e8ea",
    panel: "#141416",
    accent: "#f5a524",
  },
  {
    value: "light",
    label: "Light",
    hint: "Always light",
    bg: "#e6e1ce",
    fg: "#181610",
    panel: "#efe9d4",
    accent: "#f5a524",
  },
  {
    value: "system",
    label: "Match OS",
    hint: "Follow device",
    bg: "linear-gradient(135deg,#0a0a0b 50%,#e6e1ce 50%)",
    fg: "#e8e8ea",
    panel: "#141416",
    accent: "#f5a524",
  },
] as const;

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
                data-track="theme.change"
                onClick={() => setTheme(t.value)}
              >
                <div className={styles.themePreview} style={{ background: t.bg }}>
                  <div
                    className={styles.themePvBar}
                    style={{
                      background: t.panel,
                      borderColor: t.value === "light" ? "#c3baa0" : "#1f1f23",
                    }}
                  >
                    <div className={styles.themePvDot} style={{ background: t.accent }} />
                    <div
                      className={styles.themePvLine}
                      style={{ background: t.value === "light" ? "#6c6857" : "#71717a" }}
                    />
                  </div>
                  <div className={styles.themePvNum} style={{ color: t.fg }}>
                    $54,263
                  </div>
                  <div
                    className={styles.themePvRule}
                    style={{ background: t.value === "light" ? "#d2c9ad" : "#1f1f23" }}
                  />
                  <div
                    className={styles.themePvRule}
                    style={{ background: t.value === "light" ? "#d2c9ad" : "#1f1f23" }}
                  />
                </div>
                <div className={styles.themeInfo}>
                  <div className={styles.themeName}>{t.label}</div>
                  <div className={styles.themeHint}>{t.hint}</div>
                </div>
                {active ? <span className={styles.themeCheck}>●</span> : null}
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
