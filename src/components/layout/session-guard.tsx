"use client";

import { useEffect, useState } from "react";

import { REPORT_EVERY_MS } from "@/lib/auth/limits";

const ACTIVITY_API = "/api/auth/activity";
const RETRY_MS = 30_000;
/** Tells the app's other tabs, so using one keeps them all open. */
const DEADLINE_KEY = "wyn:locks-at";
/** Only what a person does. Scrolling can happen by itself, so the wheel stands in for it. */
const INPUTS = ["pointerdown", "keydown", "wheel", "touchstart"] as const;

/**
 * Locks the page when nobody has touched it for an hour. The server enforces the same
 * limit by itself; this tells it about activity and keeps figures off an unattended screen.
 */
export function SessionGuard({ locksIn }: { locksIn: number }) {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    const page = document.documentElement;
    let deadline = 0;
    let nextReport = 0;
    let timer: number | undefined;

    const cover = () => page.setAttribute("data-locked", "");
    const isLate = () => Date.now() >= deadline;

    function openUntil(time: number) {
      deadline = time;
      window.clearTimeout(timer);
      timer = window.setTimeout(check, Math.max(0, time - Date.now()));
      page.removeAttribute("data-locked");
      setOffline(false);
    }

    async function ask(method: "GET" | "POST") {
      const response = await fetch(ACTIVITY_API, { method });
      if (response.status === 401) {
        cover();
        const next = encodeURIComponent(window.location.pathname);
        window.location.replace(`/signin?locked=1&next=${next}`);
        return;
      }
      if (!response.ok) throw new Error(`Activity check failed with ${response.status}`);
      const answer = (await response.json()) as { locksIn: number };
      openUntil(Date.now() + answer.locksIn);
      localStorage.setItem(DEADLINE_KEY, String(deadline));
    }

    /** Asks the server, with the figures already covered if the hour has passed. */
    function check() {
      if (isLate()) cover();
      ask("GET").catch(() => {
        if (!isLate()) return;
        setOffline(true);
        window.clearTimeout(timer);
        timer = window.setTimeout(check, RETRY_MS);
      });
    }

    function onInput() {
      // The first touch after the computer slept can arrive before the timer does.
      if (isLate()) return check();
      if (Date.now() < nextReport) return;
      nextReport = Date.now() + REPORT_EVERY_MS;
      ask("POST").catch(() => {
        nextReport = Date.now() + RETRY_MS;
      });
    }
    // Phones pause apps in the background, so the timer alone isn't enough.
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    // "Back" can show a kept copy of a page from before signing out.
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      cover();
      check();
    };
    const onStorage = (event: StorageEvent) => {
      const time = Number(event.newValue);
      if (event.key === DEADLINE_KEY && time > deadline) openUntil(time);
    };

    openUntil(Date.now() + locksIn);
    INPUTS.forEach((name) => window.addEventListener(name, onInput, { passive: true }));
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("online", check);
    window.addEventListener("storage", onStorage);
    return () => {
      window.clearTimeout(timer);
      INPUTS.forEach((name) => window.removeEventListener(name, onInput));
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("online", check);
      window.removeEventListener("storage", onStorage);
    };
  }, [locksIn]);

  return (
    <div className="session-cover" role="status">
      {offline ? "Locked. Connect to the internet to unlock." : "Locked"}
    </div>
  );
}
