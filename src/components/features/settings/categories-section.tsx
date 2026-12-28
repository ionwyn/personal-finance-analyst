"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useMessages } from "@/components/actions/messages";
import { Button, IconButton, Panel } from "@/components/ui";
import type { SettingsData } from "@/lib/cycles/getSettings";
import { formatCategoryName, MAX_CATEGORY_NAME } from "@/lib/spending/category";
import { formSubmitted } from "@/lib/telemetry/capture";

import { ErrorLine, HINT_STYLE, INPUT_STYLE, LABEL_STYLE, postJSON } from "./settings-form";
import styles from "./settings.module.scss";

/** Someone's own categories, and the merchants they always want in a certain one. */
export function CategoriesSection({
  categories,
  rules,
}: {
  categories: SettingsData["categories"];
  rules: SettingsData["categoryRules"];
}) {
  const router = useRouter();
  const { ask } = useMessages();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(url: string, method: string, body: unknown) {
    setBusy(true);
    setError(null);
    try {
      await postJSON(url, method, body);
      router.refresh();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save that. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add() {
    if (await send("/api/settings/categories", "POST", { name })) {
      formSubmitted("custom-category");
      setName("");
    }
  }

  async function remove(category: SettingsData["categories"][number]) {
    const sure = await ask({
      title: `Delete “${category.name}”?`,
      text: "Its transactions go back to the bank's category, and its monthly limit is removed.",
      yes: "Delete",
      danger: true,
    });
    if (!sure) return;
    void send(`/api/settings/categories/${category.id}`, "DELETE", null);
  }

  return (
    <>
      <Panel title="Your categories" meta={`${categories.length} TOTAL`}>
        <p style={{ ...HINT_STYLE, margin: "0 0 10px", color: "var(--text-3)" }}>
          For what the bank&rsquo;s list doesn&rsquo;t have. Put transactions in one from the
          Transactions page, by pressing their category.
        </p>
        {categories.length > 0 ? (
          <table className="table fits" style={{ width: "100%" }}>
            <tbody>
              {categories.map((category) => (
                <tr key={category.id}>
                  <td>
                    <input
                      // Starts over when the saved name changes.
                      key={category.name}
                      defaultValue={category.name}
                      aria-label={`Name of ${category.name}`}
                      maxLength={MAX_CATEGORY_NAME}
                      style={{ ...INPUT_STYLE, maxWidth: 320 }}
                      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                      onBlur={async (e) => {
                        const input = e.currentTarget;
                        if (input.value.trim() === category.name) return;
                        const saved = await send(
                          `/api/settings/categories/${category.id}`,
                          "PATCH",
                          { name: input.value }
                        );
                        if (!saved) input.value = category.name;
                      }}
                    />
                  </td>
                  <td style={{ width: 40 }}>
                    <IconButton
                      label={`Delete ${category.name}`}
                      disabled={busy}
                      onClick={() => remove(category)}
                    >
                      <Trash2 size={11} />
                    </IconButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        <form
          className={`${styles.addRow} ${styles.addRowCategory}`}
          data-form="custom-category"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <label style={LABEL_STYLE}>
            Name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={MAX_CATEGORY_NAME}
              placeholder="Kids"
              required
              style={INPUT_STYLE}
            />
          </label>
          <Button type="submit" variant="primary" size="sm" disabled={busy}>
            Add
          </Button>
        </form>
        <div style={{ marginTop: 8 }}>
          <ErrorLine error={error} />
        </div>
      </Panel>

      {rules.length > 0 ? (
        <Panel title="Merchants you've sorted" meta={`${rules.length} TOTAL`}>
          <p style={{ ...HINT_STYLE, margin: "0 0 10px", color: "var(--text-3)" }}>
            Everything from these goes in the category you picked, except transactions you changed
            one by one. Removing a merchant puts the rest back in the bank&rsquo;s category.
          </p>
          <table className="table fits" style={{ width: "100%" }}>
            <thead>
              <tr>
                <th>Merchant</th>
                <th>Category</th>
                <th style={{ width: 40 }}></th>
              </tr>
            </thead>
            <tbody>
              {rules.map((rule) => (
                <tr key={rule.id}>
                  <td>
                    {rule.label}
                    {rule.direction === "in" ? " (money in)" : ""}
                  </td>
                  <td>{formatCategoryName(rule.category)}</td>
                  <td>
                    <IconButton
                      label={`Remove ${rule.label}`}
                      disabled={busy}
                      onClick={() =>
                        void send(`/api/settings/category-rules/${rule.id}`, "DELETE", null)
                      }
                    >
                      <Trash2 size={11} />
                    </IconButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      ) : null}
    </>
  );
}
