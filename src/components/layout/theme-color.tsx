"use client";

import { useEffect } from "react";
import { useTheme } from "next-themes";

import { PAGE_COLOR } from "@/styles/page-color";

/** The page tells a phone's own bars to follow the device. This makes them follow the theme picked here. */
export function ThemeColor() {
  const { resolvedTheme } = useTheme();
  useEffect(() => {
    const color = resolvedTheme === "light" ? PAGE_COLOR.light : PAGE_COLOR.dark;
    for (const tag of document.querySelectorAll('meta[name="theme-color"]')) {
      tag.setAttribute("content", color);
    }
  }, [resolvedTheme]);
  return null;
}
