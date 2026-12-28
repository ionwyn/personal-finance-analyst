"use client";

import { AlertTriangle, CircleCheck, Eye, Info, X } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";

import { CategoryIcon } from "@/components/shared/category-icon";
import { Button, IconButton } from "@/components/ui";
import { requestApi } from "@/lib/client-api";
import type { Insight, InsightTone } from "@/lib/insights/rules";
import { track } from "@/lib/telemetry/client";

import styles from "./for-you.module.scss";

const SHOWN_FIRST = 3;

const TONE: Record<InsightTone, { icon: typeof Info; label: string }> = {
  alert: { icon: AlertTriangle, label: "Needs attention" },
  watch: { icon: Eye, label: "Keep an eye on" },
  good: { icon: CircleCheck, label: "Good news" },
  info: { icon: Info, label: "Heads-up" },
};

/** What was spent, up to the budget in grey and past it in red. The words beside it say the same. */
function BudgetBar({ spent, cap }: { spent: number; cap: number }) {
  const over = Math.max(0, spent - cap);
  const whole = Math.max(spent, cap);
  return (
    <span className={styles.budget} aria-hidden="true">
      <i style={{ width: `${(Math.min(spent, cap) / whole) * 100}%` }} />
      {over ? <i data-over style={{ width: `${(over / whole) * 100}%` }} /> : null}
    </span>
  );
}

function sendDismissal(method: "POST" | "DELETE", key: string) {
  return requestApi("/api/insights/dismiss", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key }),
  });
}

export function ForYouList({ insights, canDismiss }: { insights: Insight[]; canDismiss: boolean }) {
  const [hidden, setHidden] = useState<string[]>([]);
  const [lastHidden, setLastHidden] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const visible = insights.filter((insight) => !hidden.includes(insight.key));
  const shown = expanded ? visible : visible.slice(0, SHOWN_FIRST);

  function dismiss(insight: Insight) {
    setError(null);
    setHidden((keys) => [...keys, insight.key]);
    setLastHidden(insight.key);
    track("insight_dismissed", { kind: insight.kind });
    sendDismissal("POST", insight.key).catch(() => {
      setHidden((keys) => keys.filter((key) => key !== insight.key));
      setLastHidden(null);
      setError("Couldn't hide that. Try again.");
    });
  }

  function undo(key: string) {
    setHidden((keys) => keys.filter((k) => k !== key));
    setLastHidden(null);
    sendDismissal("DELETE", key).catch(() =>
      setError("Couldn't undo that. It may stay hidden next time.")
    );
  }

  if (insights.length === 0) return null;

  return (
    <section
      className={`panel ${styles.panel}`}
      aria-label="For you"
      data-widget="dashboard.for-you"
    >
      <div className="panel-head">
        <div className="panel-title">For you</div>
        <div className={styles.headActions}>
          {lastHidden ? (
            <Button size="sm" variant="ghost" onClick={() => undo(lastHidden)}>
              Undo hide
            </Button>
          ) : null}
          {visible.length > SHOWN_FIRST ? (
            <Button
              size="sm"
              variant="ghost"
              aria-expanded={expanded}
              onClick={() => setExpanded((open) => !open)}
            >
              {expanded ? "Show fewer" : `Show all ${visible.length}`}
            </Button>
          ) : null}
        </div>
      </div>
      {error ? (
        <p className="inline-error" role="alert" style={{ padding: "8px 16px" }}>
          {error}
        </p>
      ) : null}
      {shown.length === 0 ? <p className={styles.empty}>You&rsquo;re all caught up.</p> : null}
      <ul className={styles.list}>
        {shown.map((insight) => {
          const { icon: Icon, label } = TONE[insight.tone];
          return (
            <li key={insight.key} className={styles.item} data-tone={insight.tone}>
              {insight.category ? (
                <CategoryIcon category={insight.category} size={32} />
              ) : (
                <span className={styles.icon} title={label}>
                  <Icon size={18} aria-label={label} />
                </span>
              )}
              <div className={styles.text}>
                <strong>{insight.title}</strong>
                <span>{insight.detail}</span>
              </div>
              {insight.budget ? <BudgetBar {...insight.budget} /> : null}
              <Link
                href={insight.href as Route}
                className={styles.action}
                onClick={() => track("insight_opened", { kind: insight.kind })}
              >
                {insight.action}
              </Link>
              {canDismiss ? (
                <IconButton
                  label={`Hide: ${insight.title}`}
                  variant="ghost"
                  onClick={() => dismiss(insight)}
                >
                  <X size={12} />
                </IconButton>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
