"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, ChevronUp, Download, Filter, Search } from "lucide-react";

import { useDownload } from "@/components/actions/confirm-identity";
import { isEditableTarget } from "@/components/layout/nav-items";
import { Button, DateRangePicker, FilterSelect } from "@/components/ui";
import { formatCategoryName } from "@/lib/spending/category";

const BUCKET_OPTIONS = ["spending", "income", "transfer", "savings", "settlement"];
const PENDING_OPTIONS = ["pending", "posted"];
const capitalized = (word: string) => word[0].toUpperCase() + word.slice(1);

/** How long to wait after a key press, so a word being typed is searched for once. */
const TYPING_MS = 300;

/**
 * The filters in the address. What's changed while the page still loads an earlier change is
 * added to it: starting from the address alone would lose the earlier one.
 */
function useFilterAddress(onChangedElsewhere: () => void) {
  const router = useRouter();
  const pathname = usePathname();
  const address = useSearchParams().toString();
  const [isLoading, startTransition] = useTransition();
  const wanted = useRef(address);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => clearTimeout(timer.current ?? undefined), []);
  useEffect(() => {
    if (address !== wanted.current && !isLoading && !timer.current) onChangedElsewhere();
  }, [address, isLoading, onChangedElsewhere]);

  return function change(next: Record<string, string | null>, waitMs = 0) {
    const params = new URLSearchParams(wanted.current);
    // Changing a filter changes what page 3 means, so start over.
    params.delete("page");
    for (const [key, value] of Object.entries(next)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    wanted.current = params.toString();

    clearTimeout(timer.current ?? undefined);
    timer.current = setTimeout(() => {
      timer.current = null;
      const query = wanted.current;
      startTransition(() => {
        router.replace(`${pathname}${query ? `?${query}` : ""}` as never, { scroll: false });
      });
    }, waitMs);
  };
}

type ToolbarProps = {
  initialQuery?: string;
  initialFrom?: string;
  initialTo?: string;
  initialCategory?: string;
  initialAccount?: string;
  initialBucket?: string;
  initialPending?: string;
  initialAmountMin?: string;
  initialAmountMax?: string;
  categoryOptions: string[];
  accountOptions: string[];
  categoryColors: Record<string, string>;
};

export function TransactionsToolbar(props: ToolbarProps) {
  // Someone followed a link to this same page, so the boxes start over with its filters.
  const [version, setVersion] = useState(0);
  const startOver = useCallback(() => setVersion((v) => v + 1), []);
  return <Toolbar key={version} {...props} onChangedElsewhere={startOver} />;
}

function Toolbar({
  initialQuery,
  initialFrom,
  initialTo,
  initialCategory,
  initialAccount,
  initialBucket,
  initialPending,
  initialAmountMin,
  initialAmountMax,
  categoryOptions,
  accountOptions,
  categoryColors,
  onChangedElsewhere,
}: ToolbarProps & { onChangedElsewhere: () => void }) {
  const pushParams = useFilterAddress(onChangedElsewhere);

  const [query, setQuery] = useState(initialQuery ?? "");
  const [from, setFrom] = useState(initialFrom ?? "");
  const [to, setTo] = useState(initialTo ?? "");
  const [category, setCategory] = useState<string | null>(initialCategory ?? null);
  const [account, setAccount] = useState<string | null>(initialAccount ?? null);
  const [bucket, setBucket] = useState<string | null>(initialBucket ?? null);
  const [pending, setPending] = useState<string | null>(
    initialPending === "true" ? "pending" : initialPending === "false" ? "posted" : null
  );
  const [amountMin, setAmountMin] = useState(initialAmountMin ?? "");
  const [amountMax, setAmountMax] = useState(initialAmountMax ?? "");
  const [showMore, setShowMore] = useState(
    Boolean(initialBucket || initialPending || initialAmountMin || initialAmountMax)
  );

  const searchBox = useRef<HTMLInputElement>(null);
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.defaultPrevented || isEditableTarget(event.target)) return;
      event.preventDefault();
      searchBox.current?.focus();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function onQueryChange(value: string) {
    setQuery(value);
    pushParams({ q: value || null }, TYPING_MS);
  }

  function onAmountChange(field: "amountMin" | "amountMax", value: string) {
    if (field === "amountMin") setAmountMin(value);
    else setAmountMax(value);
    pushParams({ [field]: value || null }, TYPING_MS);
  }

  const extraFilterCount = [bucket, pending, amountMin || amountMax ? "amount" : null].filter(
    Boolean
  ).length;

  return (
    <div className="tx-toolbar">
      <div className="search">
        <Search size={13} style={{ color: "var(--text-3)" }} />
        <input
          ref={searchBox}
          aria-label="Search transactions"
          aria-keyshortcuts="/"
          placeholder="Search merchant, category, account…"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
        />
        <kbd className="kbd">/</kbd>
      </div>

      <DateRangePicker
        from={from}
        to={to}
        onChange={(f, t) => {
          setFrom(f);
          setTo(t);
          pushParams({ from: f || null, to: t || null });
        }}
      />

      <FilterSelect
        label="Category"
        value={category}
        options={categoryOptions}
        dotMap={categoryColors}
        labelFor={formatCategoryName}
        onChange={(v) => {
          setCategory(v);
          pushParams({ category: v });
        }}
      />
      <FilterSelect
        label="Account"
        value={account}
        options={accountOptions}
        onChange={(v) => {
          setAccount(v);
          pushParams({ account: v });
        }}
      />

      <span style={{ flex: 1 }} />
      <Button
        variant="ghost"
        size="sm"
        icon={<Filter size={12} />}
        style={{
          color: extraFilterCount > 0 ? "var(--accent-text)" : "var(--text-3)",
          fontWeight: extraFilterCount > 0 ? 600 : undefined,
        }}
        data-track={showMore ? undefined : "transactions.filter"}
        onClick={() => setShowMore((v) => !v)}
      >
        More filters
        {extraFilterCount > 0 ? (
          <span
            style={{
              marginLeft: 4,
              fontSize: 12,
              background: "var(--brand)",
              color: "var(--on-brand)",
              borderRadius: "var(--radius-full)",
              padding: "1px 5px",
              lineHeight: 1.4,
            }}
          >
            {extraFilterCount}
          </span>
        ) : null}
        {showMore ? (
          <ChevronUp size={12} style={{ marginLeft: 2, opacity: 0.6 }} />
        ) : (
          <ChevronDown size={12} style={{ marginLeft: 2, opacity: 0.6 }} />
        )}
      </Button>

      {showMore && (
        <div
          style={{
            width: "100%",
            display: "flex",
            flexWrap: "wrap",
            gap: 8,
            alignItems: "center",
            paddingTop: 8,
            borderTop: "1px solid var(--border)",
            marginTop: 4,
          }}
        >
          <FilterSelect
            label="Type"
            value={bucket}
            options={BUCKET_OPTIONS}
            labelFor={capitalized}
            onChange={(v) => {
              setBucket(v);
              pushParams({ bucket: v });
            }}
          />
          <FilterSelect
            label="Status"
            value={pending}
            options={PENDING_OPTIONS}
            labelFor={capitalized}
            onChange={(v) => {
              setPending(v);
              pushParams({ pending: v === "pending" ? "true" : v === "posted" ? "false" : null });
            }}
          />
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 4,
              border: "1px dashed var(--border)",
              borderRadius: "var(--radius)",
              padding: "4px 10px",
              fontSize: 14,
              color: amountMin || amountMax ? "var(--text)" : "var(--text-3)",
            }}
          >
            <span style={{ marginRight: 2 }}>$</span>
            <input
              type="number"
              min={0}
              aria-label="Smallest amount"
              placeholder="Min"
              value={amountMin}
              onChange={(e) => onAmountChange("amountMin", e.target.value)}
              style={{
                width: 60,
                background: "none",
                border: "none",
                outline: "none",
                fontFamily: "inherit",
                fontSize: "inherit",
                color: "inherit",
              }}
            />
            <span style={{ opacity: 0.4 }}>—</span>
            <input
              type="number"
              min={0}
              aria-label="Largest amount"
              placeholder="Max"
              value={amountMax}
              onChange={(e) => onAmountChange("amountMax", e.target.value)}
              style={{
                width: 60,
                background: "none",
                border: "none",
                outline: "none",
                fontFamily: "inherit",
                fontSize: "inherit",
                color: "inherit",
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export function ExportCsvButton({ from, to }: { from: string; to: string }) {
  const searchParams = useSearchParams();
  const { download, error } = useDownload();

  function exportCsv() {
    const params = new URLSearchParams(searchParams?.toString() ?? "");
    if (!params.has("from")) params.set("from", from);
    if (!params.has("to")) params.set("to", to);

    void download(`/api/transactions/export?${params.toString()}`);
  }

  return (
    <>
      <Button
        icon={<Download size={12} />}
        title="Export filtered transactions as CSV"
        data-track="transactions.export"
        data-silent
        onClick={exportCsv}
      >
        Export CSV
      </Button>
      {error ? (
        <span className="inline-error" role="alert">
          {error}
        </span>
      ) : null}
    </>
  );
}
