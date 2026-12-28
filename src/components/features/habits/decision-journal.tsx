"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState, useTransition } from "react";

import { useMessages } from "@/components/actions/messages";
import { Button, Input, Panel, SegmentedControl } from "@/components/ui";
import { requestApi } from "@/lib/client-api";
import {
  type Action,
  type Calibration,
  REVIEWS_NEEDED,
  type Sureness,
  type Verdict,
} from "@/lib/habits/habits";
import type { NewNote, Review } from "@/lib/habits/requests";
import type { Note } from "@/lib/habits/store";

import { Bars } from "./bars";
import styles from "./habits.module.scss";
import { dayLabel } from "./labels";

const ACTION: Record<Action, string> = { BUY: "Buy", SELL: "Sell", WAIT: "Wait" };
const SURE: Record<Sureness, string> = {
  GUESS: "It’s a guess",
  FAIRLY: "Fairly sure",
  VERY: "Very sure",
};
const VERDICT: Record<Verdict, string> = { RIGHT: "Yes", WRONG: "No", UNCLEAR: "Can’t tell" };
const TURNED_OUT: Record<Verdict, string> = {
  RIGHT: "You were right",
  WRONG: "You were wrong",
  UNCLEAR: "Can’t tell",
};
const REVIEW_IN = { "1": "1 month", "3": "3 months", "6": "6 months", "12": "1 year" };
type ReviewIn = keyof typeof REVIEW_IN;

const optionsOf = <T extends string>(labels: Record<T, string>) =>
  (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));

const NOTES_SHOWN = 5;

/** Sends one change and then loads the page's data again. */
function useSave() {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(path: string, method: string, body?: NewNote | Review) {
    setSaving(true);
    setError(null);
    try {
      await requestApi(`/api/habits/notes${path}`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body && JSON.stringify(body),
      });
      startRefresh(() => router.refresh());
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t save that. Try again.");
      return false;
    } finally {
      setSaving(false);
    }
  }
  return { save, busy: saving || refreshing, error };
}

export function DecisionJournal({
  notes,
  calibration,
}: {
  notes: Note[];
  calibration: Calibration;
}) {
  const [showAll, setShowAll] = useState(false);
  // What's waiting for an answer comes first.
  const ordered = [...notes].sort((a, b) => Number(b.isDue) - Number(a.isDue));
  const shown = showAll ? ordered : ordered.slice(0, NOTES_SHOWN);

  return (
    <Panel title="Decision journal" flush>
      <NewDecision />
      {notes.length > 0 ? <BeingRight {...calibration} /> : null}
      <ul className={styles.notes}>
        {shown.map((note) => (
          <Decision key={note.id} note={note} />
        ))}
      </ul>
      {ordered.length > NOTES_SHOWN ? (
        <div className={styles.lead}>
          <Button size="sm" variant="ghost" onClick={() => setShowAll((all) => !all)}>
            {showAll ? "Show fewer" : `Show all ${ordered.length}`}
          </Button>
        </div>
      ) : null}
    </Panel>
  );
}

function NewDecision() {
  const { save, busy, error } = useSave();
  const [action, setAction] = useState<Action>("BUY");
  const [symbol, setSymbol] = useState("");
  const [reason, setReason] = useState("");
  const [sureness, setSureness] = useState<Sureness>("FAIRLY");
  const [reviewIn, setReviewIn] = useState<ReviewIn>("3");

  async function submit(event: FormEvent) {
    event.preventDefault();
    const saved = await save("", "POST", {
      action,
      symbol: symbol.trim() || null,
      reason,
      sureness,
      reviewInMonths: Number(reviewIn) as NewNote["reviewInMonths"],
    });
    if (!saved) return;
    setSymbol("");
    setReason("");
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <p className={styles.text}>
        Write down why, before you know how it turns out. Later you’ll be asked whether you were
        right.
      </p>
      <div className={styles.fields}>
        <div className={styles.field}>
          What you decided
          <SegmentedControl
            label="What you decided"
            value={action}
            options={optionsOf(ACTION)}
            onChange={setAction}
          />
        </div>
        <label className={styles.field}>
          Ticker, if there is one
          <Input
            value={symbol}
            maxLength={20}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setSymbol(event.target.value)}
          />
        </label>
      </div>
      <label className={`${styles.field} ${styles.wide}`}>
        Why, and what you expect to happen
        <textarea
          className={styles.area}
          value={reason}
          maxLength={2000}
          required
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      <div className={styles.fields}>
        <div className={styles.field}>
          How sure you are
          <SegmentedControl
            label="How sure you are"
            value={sureness}
            options={optionsOf(SURE)}
            onChange={setSureness}
          />
        </div>
        <div className={styles.field}>
          Look back in
          <SegmentedControl
            label="Look back in"
            value={reviewIn}
            options={optionsOf(REVIEW_IN)}
            onChange={setReviewIn}
          />
        </div>
      </div>
      <div className={styles.actions}>
        <Button type="submit" variant="primary" disabled={busy || !reason.trim()}>
          Save decision
        </Button>
        {error ? (
          <span className="inline-error" role="alert">
            {error}
          </span>
        ) : null}
      </div>
    </form>
  );
}

function BeingRight({ judged, levels }: Calibration) {
  if (judged < REVIEWS_NEEDED) {
    return (
      <div className={styles.lead}>
        <p className={styles.text}>
          Once you’ve judged {REVIEWS_NEEDED} decisions right or wrong, this shows whether you’re
          right more often when you feel surer. So far: {judged}.
        </p>
      </div>
    );
  }
  return (
    <div className={styles.lead}>
      <p className={styles.finding}>How often you were right</p>
      <Bars
        rows={levels
          .filter((level) => level.judged > 0)
          .map(({ sureness, judged: of, right }) => ({
            name: SURE[sureness],
            share: right / of,
            value: `${right} of ${of}`,
          }))}
      />
    </div>
  );
}

function Decision({ note }: { note: Note }) {
  const { save, busy, error } = useSave();
  const { removeWithUndo } = useMessages();
  const [reviewing, setReviewing] = useState(false);
  const [removed, setRemoved] = useState(false);

  function remove() {
    setRemoved(true);
    removeWithUndo({
      text: "Decision deleted",
      url: `/api/habits/notes/${note.id}`,
      restore: () => setRemoved(false),
    });
  }

  if (removed) return null;
  return (
    <li>
      <div className={styles.noteHead}>
        <strong>
          {ACTION[note.action]}
          {note.symbol ? ` ${note.symbol}` : null}
        </strong>
        <span>{dayLabel(note.writtenOn)}</span>
        <span>{SURE[note.sureness]}</span>
        {note.verdict ? (
          <span>{TURNED_OUT[note.verdict]}</span>
        ) : note.isDue ? (
          <span className={styles.due}>Time to look back</span>
        ) : (
          <span>Look back on {dayLabel(note.reviewOn)}</span>
        )}
      </div>
      <p className={styles.reason}>{note.reason}</p>
      {note.lesson ? <p className={styles.reason}>Looking back: {note.lesson}</p> : null}
      {reviewing ? (
        <LookBack
          note={note}
          onDone={() => setReviewing(false)}
          onSave={(review) => save(`/${note.id}`, "PATCH", review)}
          busy={busy}
        />
      ) : (
        <div className={styles.actions}>
          <Button
            size="sm"
            variant={note.isDue ? "primary" : "default"}
            onClick={() => setReviewing(true)}
          >
            {note.verdict ? "Change your answer" : "Look back"}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={remove}>
            Delete
          </Button>
        </div>
      )}
      {error ? (
        <span className="inline-error" role="alert">
          {error}
        </span>
      ) : null}
    </li>
  );
}

function LookBack({
  note,
  busy,
  onSave,
  onDone,
}: {
  note: Note;
  busy: boolean;
  onSave: (review: Review) => Promise<boolean>;
  onDone: () => void;
}) {
  const [verdict, setVerdict] = useState<Verdict>(note.verdict ?? "UNCLEAR");
  const [lesson, setLesson] = useState(note.lesson ?? "");

  return (
    <form
      className={styles.review}
      onSubmit={async (event) => {
        event.preventDefault();
        if (await onSave({ verdict, lesson })) onDone();
      }}
    >
      <div className={styles.field}>
        Were you right?
        <SegmentedControl
          label="Were you right?"
          value={verdict}
          options={optionsOf(VERDICT)}
          onChange={setVerdict}
        />
      </div>
      <label className={`${styles.field} ${styles.wide}`}>
        What you’d tell yourself next time (optional)
        <textarea
          className={styles.area}
          value={lesson}
          maxLength={2000}
          onChange={(event) => setLesson(event.target.value)}
        />
      </label>
      <div className={styles.actions}>
        <Button type="submit" size="sm" variant="primary" disabled={busy}>
          Save
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
