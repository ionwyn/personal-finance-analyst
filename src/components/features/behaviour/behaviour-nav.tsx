"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";

import { SegmentedControl } from "@/components/ui";
import { PERIODS, readFilters } from "@/lib/behaviour/filters";

import styles from "./behaviour.module.scss";

const TABS = [
  ["", "Overview"],
  ["/suggestions", "What to do next"],
  ["/live", "Right now"],
  ["/features", "Features"],
  ["/funnels", "Funnels"],
  ["/journeys", "Journeys"],
  ["/retention", "Retention"],
  ["/friction", "Friction"],
  ["/experiments", "Experiments"],
  ["/pipeline", "Pipeline"],
] as const;

const ROOT = "/admin/behaviour";
/** These are about now, or have a period of their own. */
const WITHOUT_PERIOD = [`${ROOT}/live`, `${ROOT}/experiments`, `${ROOT}/pipeline`];

/** Tabs and filters for every dashboard. The filters follow you from tab to tab. */
export function BehaviourNav() {
  const pathname = usePathname() ?? ROOT;
  const router = useRouter();
  const params = useSearchParams();
  const filters = readFilters(Object.fromEntries(params));
  const [pending, startTransition] = useTransition();

  const change = (name: "data" | "days", value: string) => {
    const next = new URLSearchParams(params);
    next.set(name, value);
    startTransition(() => router.replace(`${pathname}?${next}` as never, { scroll: false }));
  };
  const shared = new URLSearchParams({ data: filters.dataset, days: String(filters.days) });

  return (
    <>
      <div className={styles.bar}>
        <nav className={styles.tabs} aria-label="Dashboards">
          {TABS.map(([path, label]) => {
            const active = pathname === ROOT + path;
            return (
              <Link
                key={path}
                href={`${ROOT}${path}?${shared}` as never}
                className={clsx(styles.tab, active && styles.tabOn)}
                aria-current={active ? "page" : undefined}
              >
                {label}
              </Link>
            );
          })}
        </nav>
        <div className={clsx(styles.filters, pending && styles.pending)} aria-busy={pending}>
          <SegmentedControl
            label="Whose data"
            value={filters.dataset}
            onChange={(value) => change("data", value)}
            options={[
              { value: "live", label: "Live" },
              { value: "sim", label: "Simulated" },
            ]}
          />
          {WITHOUT_PERIOD.includes(pathname) ? null : (
            <SegmentedControl
              label="Period"
              value={String(filters.days)}
              onChange={(value) => change("days", value)}
              options={PERIODS.map((days) => ({
                value: String(days),
                label: `${days / 7} ${days === 7 ? "week" : "weeks"}`,
              }))}
            />
          )}
        </div>
      </div>
      {filters.dataset === "sim" ? (
        <div className={styles.banner} role="note">
          <strong>Simulated data.</strong> These people are made up, and nothing here is about your
          users.
        </div>
      ) : null}
    </>
  );
}
