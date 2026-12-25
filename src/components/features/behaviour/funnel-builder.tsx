"use client";

import { Plus, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { Button, IconButton, Panel } from "@/components/ui";
import { FUNNEL_PRESETS, STEP_CHOICES, stepLabel, writeSteps } from "@/lib/behaviour/funnels";
import { MAX_FUNNEL_STEPS } from "@/lib/telemetry/contract/queries";

import styles from "./behaviour.module.scss";

/** Every change goes straight into the address, so there is nothing to save. */
export function FunnelBuilder({ codes, pages }: { codes: string[]; pages: string[] }) {
  const pathname = usePathname();
  const router = useRouter();
  const params = useSearchParams();

  const urlFor = (steps: string[]) => {
    const next = new URLSearchParams(params);
    next.set("steps", writeSteps(steps));
    return `${pathname}?${next}` as never;
  };
  const change = (steps: string[]) => router.replace(urlFor(steps), { scroll: false });
  const pageChoices = [
    ...new Set([
      ...pages.map((path) => `page:${path}`),
      ...codes.filter((c) => c.startsWith("page:")),
    ]),
  ].sort();

  return (
    <Panel title="Steps" flush>
      <div className={styles.builder}>
        <div className={styles.presets}>
          {FUNNEL_PRESETS.map((preset) => {
            const active = writeSteps(preset.steps) === writeSteps(codes);
            return (
              <Link
                key={preset.id}
                href={urlFor(preset.steps)}
                scroll={false}
                className={`${styles.tab} ${active ? styles.tabOn : ""}`}
                aria-current={active ? "true" : undefined}
              >
                {preset.label}
              </Link>
            );
          })}
        </div>
        {codes.map((code, index) => (
          <div key={index} className={styles.builderRow}>
            <span>{index + 1}.</span>
            <select
              className={styles.select}
              aria-label={`Step ${index + 1}`}
              value={code}
              onChange={(event) =>
                change(codes.map((old, i) => (i === index ? event.target.value : old)))
              }
            >
              <optgroup label="Pages">
                {pageChoices.map((choice) => (
                  <option key={choice} value={choice}>
                    {stepLabel(choice)}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Features and forms">
                {STEP_CHOICES.map((choice) => (
                  <option key={choice} value={choice}>
                    {stepLabel(choice)}
                  </option>
                ))}
              </optgroup>
            </select>
            {codes.length > 2 ? (
              <IconButton
                label={`Remove step ${index + 1}`}
                onClick={() => change(codes.filter((_, i) => i !== index))}
              >
                <X size={13} />
              </IconButton>
            ) : null}
          </div>
        ))}
        {codes.length < MAX_FUNNEL_STEPS ? (
          <div>
            <Button size="sm" onClick={() => change([...codes, codes[codes.length - 1]])}>
              <Plus size={12} /> Add a step
            </Button>
          </div>
        ) : null}
      </div>
    </Panel>
  );
}
