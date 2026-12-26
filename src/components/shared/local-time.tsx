"use client";

import { useSyncExternalStore } from "react";

import { formatDateTime } from "@/lib/format";

const never = () => () => {};

/**
 * An exact date and time, written by the visitor's own device. The server's time zone
 * rules can be out of date, which would make this an hour wrong.
 */
export function LocalTime({ at }: { at: string }) {
  const text = useSyncExternalStore(
    never,
    () => formatDateTime(at),
    () => ""
  );
  return <time dateTime={at}>{text}</time>;
}
