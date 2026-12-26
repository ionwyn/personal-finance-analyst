"use client";

import { useExperiment } from "@/components/telemetry/experiments";

import styles from "./budgets.module.scss";

const IDEAS = ["Emergency fund", "Vacation", "New car", "Home down payment"];

/** Names to pick from. Part of an experiment, so not everyone sees them. */
export function GoalIdeas({ onPick }: { onPick: (name: string) => void }) {
  if (useExperiment("goal-ideas") === "usual") return null;
  return (
    <div className={styles.ideas} role="group" aria-label="Ideas for a name">
      {IDEAS.map((idea) => (
        <button
          key={idea}
          type="button"
          className={styles.idea}
          data-track="goal.idea"
          onClick={() => onPick(idea)}
        >
          {idea}
        </button>
      ))}
    </div>
  );
}
