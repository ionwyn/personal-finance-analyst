"use client";

import Link from "next/link";
import type { Route } from "next";

import { useShowPicked } from "./use-show-picked";

/** The pages of one part of the app, side by side under its title. */
export function TabLinks<Key extends string>({
  tabs,
  active,
}: {
  tabs: { key: Key; href: string; label: string }[];
  active: Key;
}) {
  const row = useShowPicked<HTMLDivElement>(active);
  return (
    <div ref={row} className="invest-tabs" role="tablist">
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href as Route}
          role="tab"
          aria-selected={active === tab.key}
          className={"invest-tab " + (active === tab.key ? "on" : "")}
        >
          {tab.label}
        </Link>
      ))}
    </div>
  );
}
