"use client";

import { type ReactNode, useId, useState } from "react";

import styles from "./plan.module.scss";

/**
 * A number the user can edit. It reports every valid keystroke through `onChange`
 * so charts follow along, and `onCommit` once they're done, which is when it is
 * worth saving. Clearing an optional field reports null.
 */
export function NumberField({
  label,
  labelFor,
  hint,
  value,
  placeholder,
  prefix,
  suffix,
  min = 0,
  max,
  step = 1,
  optional = false,
  onChange,
  onCommit,
}: {
  label: string;
  /** What this belongs to, for screen readers when the same label repeats in a list. */
  labelFor?: string;
  hint?: ReactNode;
  value: number | null;
  placeholder?: string;
  prefix?: string;
  suffix?: string;
  min?: number;
  max?: number;
  step?: number;
  optional?: boolean;
  onChange: (value: number | null) => void;
  onCommit?: (value: number | null) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (value === null ? "" : String(value));

  function parse(text: string): number | null | undefined {
    if (text.trim() === "") return optional ? null : undefined;
    const parsed = Number(text);
    if (!Number.isFinite(parsed) || parsed < min) return undefined;
    return max !== undefined ? Math.min(parsed, max) : parsed;
  }

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.fieldLabel}>
        {label}
      </label>
      <div className={styles.fieldBox}>
        {prefix ? <span aria-hidden="true">{prefix}</span> : null}
        <input
          id={id}
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          step={step}
          value={shown}
          placeholder={placeholder}
          aria-label={labelFor ? `${label}, ${labelFor}` : undefined}
          aria-describedby={hint ? `${id}-hint` : undefined}
          onChange={(event) => {
            setDraft(event.target.value);
            const parsed = parse(event.target.value);
            if (parsed !== undefined) onChange(parsed);
          }}
          onBlur={(event) => {
            const parsed = parse(event.target.value);
            // An invalid or emptied field goes back to the last good value.
            setDraft(null);
            if (draft !== null && parsed !== undefined) onCommit?.(parsed);
          }}
        />
        {suffix ? <span aria-hidden="true">{suffix}</span> : null}
      </div>
      {hint ? (
        <div id={`${id}-hint`} className={styles.fieldHint}>
          {hint}
        </div>
      ) : null}
    </div>
  );
}
