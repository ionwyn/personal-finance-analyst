import { useEffect, useRef } from "react";

/** Keeps the picked tab in sight in a row of tabs that scrolls sideways, as on a phone. */
export function useShowPicked<Row extends HTMLElement>(picked: string) {
  const ref = useRef<Row>(null);
  useEffect(() => {
    const row = ref.current;
    const tab = row?.querySelector(".on, [aria-current]")?.getBoundingClientRect();
    if (!row || !tab) return;
    const around = row.getBoundingClientRect();
    row.scrollLeft += tab.left + tab.width / 2 - (around.left + around.width / 2);
  }, [picked]);
  return ref;
}
