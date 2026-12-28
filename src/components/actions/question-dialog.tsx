"use client";

import { useEffect, useRef } from "react";

import { Button } from "@/components/ui/button";

import styles from "./confirm-dialog.module.scss";
import type { Question } from "./messages";

export function QuestionDialog({
  question: { title, text = [], yes, danger = false, onlyYes = false },
  onAnswer,
}: {
  question: Question;
  onAnswer: (yes: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const paragraphs = [text].flat();
  const saidYes = useRef(false);

  useEffect(() => dialog.current?.showModal(), []);

  /** Closing it the browser's way puts the focus back where it was. */
  function answer(yes: boolean) {
    saidYes.current = yes;
    dialog.current?.close();
  }

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby="question-title"
      aria-describedby={paragraphs.length ? "question-text" : undefined}
      // Escape closes it too, and that's never a yes.
      onClose={() => onAnswer(saidYes.current)}
    >
      <h2 id="question-title">{title}</h2>
      <div id="question-text">
        {paragraphs.map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
      </div>
      <div className={styles.actions}>
        {/* Enter should never delete something by itself, so Cancel starts with the focus. */}
        {onlyYes ? null : (
          <Button autoFocus onClick={() => answer(false)}>
            Cancel
          </Button>
        )}
        <Button
          variant={danger ? "danger" : "primary"}
          autoFocus={onlyYes}
          onClick={() => answer(true)}
        >
          {yes}
        </Button>
      </div>
    </dialog>
  );
}
