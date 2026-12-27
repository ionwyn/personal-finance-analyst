"use client";

import clsx from "clsx";
import { Check, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useState, useTransition } from "react";

import { PlaidLinkButton } from "@/components/actions/plaid-link-button";
import { useBillCandidates } from "@/components/features/cycles/use-bill-candidates";
import { AddBill, BILL_FREQUENCY_WORDS } from "@/components/features/settings/add-bill";
import {
  PaydayFields,
  paydayProblem,
  paydayUpdate,
} from "@/components/features/settings/payday-fields";
import {
  ErrorLine,
  LABEL_STYLE,
  NUMBER_INPUT_STYLE,
  postJSON,
} from "@/components/features/settings/settings-form";
import { Button, Panel } from "@/components/ui";
import { formatUtcDay } from "@/lib/app-day";
import { fromISODate, type ISODate } from "@/lib/calendar/dates";
import { PAY_FREQUENCY_WORDS } from "@/lib/cycles/pay-rule";
import type { Frequency } from "@/lib/cycles/types";
import { formatMoney, plural } from "@/lib/format";
import type { Setup } from "@/lib/setup/getSetup";
import { nextStep, SETUP_STEPS, type SetupStep } from "@/lib/setup/steps";
import { formSubmitted } from "@/lib/telemetry/capture";

import styles from "./setup-guide.module.scss";

const TITLES: Record<SetupStep, string> = {
  bank: "Link the account you're paid into",
  payday: "Say when you're paid",
  bills: "Add your regular bills",
  buffer: "Choose a safety buffer",
};

const longDay = (iso: ISODate) =>
  formatUtcDay(fromISODate(iso), { weekday: "long", month: "long", day: "numeric" });

/** Saves something, then shows the page again with it. One at a time. */
function useSave() {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(work: () => Promise<unknown>) {
    setSaving(true);
    setError(null);
    try {
      await work();
      startTransition(() => router.refresh());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save that. Try again.");
    } finally {
      setSaving(false);
    }
  }
  return { save, busy: saving || refreshing, error, setError };
}

const markDone = (step: Exclude<SetupStep, "bank">) =>
  postJSON("/api/settings/setup", "POST", { step });

/** The way from a new account to a figure someone can use. Shows on the dashboard until it's done. */
export function SetupGuide({ setup }: { setup: Setup }) {
  const { done, result } = setup;
  const { save, busy, error } = useSave();
  const current = nextStep(done);
  const count = SETUP_STEPS.filter((step) => done[step]).length;
  const finish = () => save(() => postJSON("/api/settings/setup", "POST", { finished: true }));

  const content: Record<SetupStep, ReactNode> = {
    bank: <BankStep />,
    payday: <PaydayStep setup={setup} />,
    bills: <BillsStep setup={setup} />,
    buffer: <BufferStep setup={setup} />,
  };

  return (
    <Panel
      title="Get set up"
      widget="dashboard.setup"
      actions={
        <div className={styles.head}>
          <span className="panel-meta">
            {count} OF {SETUP_STEPS.length} DONE
          </span>
          {done.bank && !result ? (
            <button
              type="button"
              className={styles.hide}
              onClick={finish}
              disabled={busy}
              data-track="setup.hide"
            >
              <X size={12} aria-hidden="true" />
              Hide this
            </button>
          ) : null}
        </div>
      }
    >
      <ol className={styles.steps}>
        {SETUP_STEPS.map((step, i) => (
          <li
            key={step}
            className={clsx(styles.step, step === current && styles.current)}
            aria-current={step === current ? "step" : undefined}
          >
            {done[step] ? (
              <span className={clsx(styles.mark, styles.done)} role="img" aria-label="Done">
                <Check size={13} aria-hidden="true" />
              </span>
            ) : (
              <span className={styles.mark} aria-hidden="true">
                {i + 1}
              </span>
            )}
            <div className={styles.body}>
              <div className={styles.title}>{TITLES[step]}</div>
              {step === current ? content[step] : null}
            </div>
          </li>
        ))}
      </ol>
      {result ? <Result result={result} busy={busy} onClose={finish} /> : null}
      <ErrorLine error={error} />
    </Panel>
  );
}

function BankStep() {
  return (
    <>
      <p>
        Your balances, spending and bills then show up here. You sign in at your bank, never here,
        and the app can only read: it can&rsquo;t move money or see your password.
      </p>
      <PlaidLinkButton />
    </>
  );
}

function PaydayStep({ setup }: { setup: Setup }) {
  const { found, arriving } = setup;
  const [payday, setPayday] = useState(setup.payday);
  const { save, busy, error, setError } = useSave();

  function submit() {
    const problem = paydayProblem(payday);
    if (problem) {
      setError(problem);
      return;
    }
    void save(async () => {
      if (found && !found.countsAsIncome) {
        await postJSON("/api/settings/income-sources", "POST", {
          label: found.name,
          matchPattern: found.name,
        });
      }
      await postJSON("/api/settings/user-settings", "PATCH", paydayUpdate(payday));
      await markDone("payday");
      formSubmitted("pay-cycle");
    });
  }

  return (
    <div data-form="pay-cycle">
      <p>
        {found ? (
          <>
            It looks like you&rsquo;re paid about <strong>{formatMoney(found.amount)}</strong>{" "}
            {PAY_FREQUENCY_WORDS[found.frequency]} by <strong>{found.name}</strong>. Check that this
            is right.
          </>
        ) : arriving ? (
          <>
            Your bank is still sending your transactions, which can take a few minutes. Fill this in
            now, or come back later and the app may have worked it out for you.
          </>
        ) : (
          <>Everything is planned from one payday to the next.</>
        )}
      </p>
      <PaydayFields value={payday} today={setup.today} onChange={setPayday} />
      <Actions
        label={found ? "That's right" : "Save"}
        busy={busy}
        error={error}
        onDone={submit}
        onSkip={() => void save(() => markDone("payday"))}
      />
    </div>
  );
}

function BillsStep({ setup }: { setup: Setup }) {
  const { candidates, billCount } = setup;
  const { save, busy, error } = useSave();
  const bills = useBillCandidates();

  return (
    <>
      <p>
        Money for these is set aside before the app says what&rsquo;s safe to save. Rent matters
        most, and it often has to be added by hand.
      </p>
      {candidates.length > 0 ? (
        <ul className={styles.bills}>
          {candidates.map((bill) => (
            <li key={bill.key}>
              <span className={styles.billName}>{bill.suggestedName}</span>
              <span className={styles.billAmount}>
                {formatMoney(bill.medianAmount)}{" "}
                {BILL_FREQUENCY_WORDS[bill.frequency as Frequency].toLowerCase()}
              </span>
              <span className={styles.billActions}>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={bills.isBusy(bill)}
                  onClick={() => bills.confirm(bill)}
                  data-track="cycle.confirm-bill"
                  aria-label={`Add ${bill.suggestedName}`}
                >
                  Add
                </Button>
                <Button
                  size="sm"
                  disabled={bills.isBusy(bill)}
                  onClick={() => bills.dismiss(bill)}
                  aria-label={`${bill.suggestedName} isn't a bill`}
                >
                  Not a bill
                </Button>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p>
          {billCount > 0
            ? "That's all the app has spotted."
            : "None spotted yet. The app looks for payments that repeat, and tells you on this page when it finds one."}
        </p>
      )}
      <ErrorLine error={bills.error} />
      <AddBill />
      {billCount > 0 ? <p>{plural(billCount, "bill")} added.</p> : null}
      <Actions
        label={billCount > 0 ? "Done" : "I'll add them later"}
        quiet={billCount === 0}
        busy={busy}
        error={error}
        onDone={() => void save(() => markDone("bills"))}
      />
    </>
  );
}

function BufferStep({ setup }: { setup: Setup }) {
  const [buffer, setBuffer] = useState(String(setup.buffer));
  const [cardDay, setCardDay] = useState(setup.cardDay ? String(setup.cardDay) : "");
  const { save, busy, error } = useSave();

  return (
    <div data-form="safety-buffer">
      <p>
        Money that always stays in your account, so a surprise doesn&rsquo;t leave you short. $100
        to $500 is common.
      </p>
      <div className={styles.fields}>
        <label style={LABEL_STYLE}>
          Safety buffer
          <input
            type="number"
            min="0"
            step="50"
            value={buffer}
            onChange={(e) => setBuffer(e.target.value)}
            style={NUMBER_INPUT_STYLE}
          />
        </label>
        {setup.hasCard ? (
          <label style={LABEL_STYLE}>
            Day your card payment is due
            <input
              type="number"
              min={1}
              max={31}
              value={cardDay}
              onChange={(e) => setCardDay(e.target.value)}
              placeholder="e.g. 21"
              style={NUMBER_INPUT_STYLE}
            />
          </label>
        ) : null}
      </div>
      <Actions
        label="Save"
        busy={busy}
        error={error}
        onDone={() =>
          void save(async () => {
            await postJSON("/api/settings/user-settings", "PATCH", {
              sweepBuffer: Number(buffer) || 0,
              ...(cardDay ? { ccPaymentDayOfMonth: Number(cardDay) } : {}),
            });
            await markDone("buffer");
            formSubmitted("safety-buffer");
          })
        }
      />
    </div>
  );
}

function Result({
  result: { safeToSave, shortBy, nextPayday },
  busy,
  onClose,
}: {
  result: NonNullable<Setup["result"]>;
  busy: boolean;
  onClose: () => void;
}) {
  return (
    <div className={styles.result} role="status">
      <p>
        {shortBy > 0 ? (
          <>
            You&rsquo;re set up. Bills, card debt and your buffer come to{" "}
            <strong>{formatMoney(shortBy)}</strong> more than what&rsquo;s in your account, so hold
            off on saving until {longDay(nextPayday)}.
          </>
        ) : (
          <>
            You&rsquo;re set up. Right now you could move <strong>{formatMoney(safeToSave)}</strong>{" "}
            to savings and still cover everything until {longDay(nextPayday)}.
          </>
        )}
      </p>
      <div className={styles.actions}>
        <Link className="btn btn-sm" href="/app/cycles">
          See how that&rsquo;s worked out
        </Link>
        <Button size="sm" variant="primary" onClick={onClose} disabled={busy}>
          Finish
        </Button>
      </div>
    </div>
  );
}

function Actions({
  label,
  quiet = false,
  busy,
  error,
  onDone,
  onSkip,
}: {
  label: string;
  /** For moving on without having done anything. */
  quiet?: boolean;
  busy: boolean;
  error: string | null;
  onDone: () => void;
  onSkip?: () => void;
}) {
  return (
    <div className={styles.actions}>
      <Button variant={quiet ? undefined : "primary"} onClick={onDone} disabled={busy}>
        {busy ? "Saving…" : label}
      </Button>
      {onSkip ? (
        <Button variant="ghost" onClick={onSkip} disabled={busy}>
          Skip for now
        </Button>
      ) : null}
      <ErrorLine error={error} />
    </div>
  );
}
