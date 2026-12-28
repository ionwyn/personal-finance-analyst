"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** How far below the screen something starts loading, so it's usually there when you reach it. */
const HEAD_START = "300px";

/**
 * Puts off its content until you scroll near it. For charts: their code and drawing then cost
 * nothing on a visit that never gets that far. It keeps the space, so nothing jumps.
 */
export function OnScroll({
  children,
  width = "100%",
  height = "100%",
}: {
  children: ReactNode;
  width?: number | string;
  height?: number | string;
}) {
  const spot = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);

  useEffect(() => {
    if (near || !spot.current) return;
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && setNear(true), {
      rootMargin: HEAD_START,
    });
    observer.observe(spot.current);
    // Paper has no scrolling: what's printed has to be there.
    const show = () => setNear(true);
    window.addEventListener("beforeprint", show);
    return () => {
      observer.disconnect();
      window.removeEventListener("beforeprint", show);
    };
  }, [near]);

  return near ? children : <div ref={spot} aria-hidden style={{ width, height }} />;
}
