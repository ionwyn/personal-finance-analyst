"use client";

import type { ReactNode } from "react";
import { Switch as AriaSwitch } from "react-aria-components";

import styles from "./switch.module.scss";

export type SwitchProps = {
  isSelected: boolean;
  onChange: (isSelected: boolean) => void;
  isDisabled?: boolean;
  /** For when the visible text doesn't say what it switches. */
  "aria-label"?: string;
  /** Visible label text. */
  children: ReactNode;
};

/** Toggle switch built on react-aria's Switch — keyboard, focus and ARIA handled. */
export function Switch({ children, ...props }: SwitchProps) {
  return (
    <AriaSwitch {...props} className={styles.switch}>
      <span className={styles.track} />
      {children}
    </AriaSwitch>
  );
}
