"use client";

import { Compass, X } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";

import { useExperiment } from "@/components/telemetry/experiments";
import { IconButton } from "@/components/ui";
import { requestApi } from "@/lib/client-api";
import { type ToolId, TOOLS } from "@/lib/telemetry/contract/tools";

import styles from "./tool-tip.module.scss";

/** One part of the app this person hasn't opened yet. Half of them see it: it's an experiment. */
export function ToolTip({ tool }: { tool: ToolId }) {
  const variant = useExperiment("tool-tip");
  const [state, setState] = useState<"shown" | "hidden" | "failed">("shown");
  if (variant === "usual" || state === "hidden") return null;

  const { path, name, about } = TOOLS[tool];
  function hide() {
    setState("hidden");
    requestApi("/api/telemetry/tips", { method: "DELETE" }).catch(() => setState("failed"));
  }

  return (
    <aside className={styles.tip} aria-label="Something you haven’t tried">
      <Compass size={16} aria-hidden="true" className={styles.icon} />
      <div className={styles.text}>
        <strong>New to you: {name}</strong>
        <span>{about}</span>
        {state === "failed" ? (
          <span className="inline-error" role="alert">
            Couldn&rsquo;t turn tips off. Try again.
          </span>
        ) : null}
      </div>
      <Link href={path as Route} className={styles.action} data-track="tip.open">
        Take a look
      </Link>
      <IconButton
        label="Stop showing tips"
        variant="ghost"
        className={styles.hide}
        onClick={hide}
        data-track="tip.hide"
      >
        <X size={12} />
      </IconButton>
    </aside>
  );
}
