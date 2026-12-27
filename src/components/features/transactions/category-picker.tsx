"use client";

import { ChevronDown, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Button as TriggerButton, Dialog, DialogTrigger, Popover } from "react-aria-components";

import { Button } from "@/components/ui";
import { requestApi } from "@/lib/client-api";
import {
  bankCategoryOptions,
  formatCategoryName,
  MAX_CATEGORY_NAME,
} from "@/lib/spending/category";
import { choiceDirection } from "@/lib/spending/choices";

import styles from "./category-picker.module.scss";

export type CategorizedRow = {
  id: string;
  name: string;
  amount: number;
  category: string;
  categoryColor: string;
  /** What the bank calls it, when that's not what is shown. */
  bankCategory: string | null;
  byRule: boolean;
  isRefund: boolean;
};

const NEW = "__new__";

const send = (url: string, method: string, body: unknown) =>
  requestApi(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

/** A transaction's category. Pressing it lets someone pick another. */
export function CategoryPicker({ row, own }: { row: CategorizedRow; own: string[] }) {
  const [saving, startTransition] = useTransition();
  const label = formatCategoryName(row.category);

  return (
    <DialogTrigger>
      <TriggerButton
        className={`chip ${styles.trigger}`}
        aria-label={`${label}. Change the category of ${row.name}`}
        data-track="transaction.category"
      >
        <i className="sw" style={{ background: row.categoryColor }} />
        {label}
        {saving ? (
          <Loader2 size={11} className="spin" aria-hidden="true" />
        ) : (
          <ChevronDown size={11} aria-hidden="true" />
        )}
      </TriggerButton>
      <Popover className={styles.popover} placement="bottom end">
        <Dialog className={styles.dialog} aria-label={`Category of ${row.name}`}>
          {({ close }) => (
            <PickerForm row={row} own={own} startTransition={startTransition} close={close} />
          )}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}

function PickerForm({
  row,
  own,
  startTransition,
  close,
}: {
  row: CategorizedRow;
  own: string[];
  startTransition: (work: () => void) => void;
  close: () => void;
}) {
  const router = useRouter();
  const moneyIn = row.amount < 0;
  const { spending, notSpending } = bankCategoryOptions(moneyIn);
  const known = [...spending, ...notSpending].map((option) => option.value).concat(own);

  const [category, setCategory] = useState(known.includes(row.category) ? row.category : "");
  const [newName, setNewName] = useState("");
  const [everywhere, setEverywhere] = useState(row.byRule);
  const [reach, setReach] = useState<{ merchant: string | null; in: number; out: number }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let open = true;
    requestApi(`/api/transactions/${row.id}/category`)
      .then((response) => response.json())
      .then((found) => open && setReach(found))
      // Only the count is missing then. Everything still works.
      .catch(() => {});
    return () => {
      open = false;
    };
  }, [row.id]);

  async function save(chosen: string | null) {
    setBusy(true);
    setError(null);
    try {
      let target = chosen;
      if (chosen === NEW) {
        const response = await send("/api/settings/categories", "POST", { name: newName });
        target = ((await response.json()) as { category: { name: string } }).category.name;
      }
      await send(`/api/transactions/${row.id}/category`, "PUT", { category: target, everywhere });
      startTransition(() => router.refresh());
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save that. Try again.");
      setBusy(false);
    }
  }

  const direction = choiceDirection(moneyIn, row.isRefund, category);
  const others = reach?.[direction] ?? 0;
  const merchant = reach?.merchant ?? row.name;

  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        void save(category);
      }}
    >
      <strong className={styles.name}>{row.name}</strong>
      <label className={styles.field}>
        Category
        <select
          autoFocus
          value={category}
          onChange={(event) => setCategory(event.target.value)}
          required
        >
          {category === "" ? <option value="">Pick one…</option> : null}
          <optgroup label="Yours">
            {own.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
            <option value={NEW}>New category…</option>
          </optgroup>
          <optgroup label="Spending">
            {spending.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </optgroup>
          <optgroup label="Not spending">
            {notSpending.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </optgroup>
        </select>
      </label>
      {category === NEW ? (
        <label className={styles.field}>
          Name
          <input
            autoFocus
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            maxLength={MAX_CATEGORY_NAME}
            placeholder="Kids"
            required
          />
        </label>
      ) : null}
      {reach?.merchant === null ? null : (
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={everywhere}
            onChange={(event) => setEverywhere(event.target.checked)}
          />
          <span>
            {direction === "in" ? "All money from" : "Everything at"} {merchant}
            <small>
              {others > 0 ? `${others} more so far, and new ones` : "This one, and new ones"}
            </small>
          </span>
        </label>
      )}
      {error ? (
        <span className="inline-error" role="alert">
          {error}
        </span>
      ) : null}
      <div className={styles.actions}>
        <Button type="submit" size="sm" variant="primary" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </Button>
        <Button size="sm" onClick={close} disabled={busy}>
          Cancel
        </Button>
      </div>
      {row.bankCategory ? (
        <button
          type="button"
          className={styles.back}
          onClick={() => void save(null)}
          disabled={busy}
        >
          Go back to the bank&rsquo;s: {formatCategoryName(row.bankCategory)}
        </button>
      ) : null}
    </form>
  );
}
