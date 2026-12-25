"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

import styles from "./behaviour.module.scss";

export function PagePicker({ path, pages }: { path: string; pages: string[] }) {
  const pathname = usePathname();
  const router = useRouter();
  const params = useSearchParams();
  const choices = [...new Set([...pages, path])].sort();

  return (
    <label className={styles.builderRow}>
      Page
      <select
        className={styles.select}
        value={path}
        onChange={(event) => {
          const next = new URLSearchParams(params);
          next.set("page", event.target.value);
          router.replace(`${pathname}?${next}` as never, { scroll: false });
        }}
      >
        {choices.map((choice) => (
          <option key={choice}>{choice}</option>
        ))}
      </select>
    </label>
  );
}
