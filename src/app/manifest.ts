import type { MetadataRoute } from "next";

import { PAGE_COLOR } from "@/styles/page-color";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "WYN Financial",
    short_name: "WYN",
    description: "Banking and investing in one place.",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    background_color: PAGE_COLOR.dark,
    theme_color: PAGE_COLOR.dark,
    icons: [
      {
        src: "/icons/wyn-icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icons/wyn-icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/icons/wyn-maskable-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icons/wyn-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      {
        name: "Dashboard",
        short_name: "Dashboard",
        url: "/app?home=1",
        icons: [{ src: "/icons/wyn-icon-192.png", sizes: "192x192" }],
      },
      {
        name: "Transactions",
        short_name: "Tx",
        url: "/app/transactions",
        icons: [{ src: "/icons/wyn-icon-192.png", sizes: "192x192" }],
      },
      {
        name: "Holdings",
        short_name: "Holdings",
        url: "/app/portfolio/holdings",
        icons: [{ src: "/icons/wyn-icon-192.png", sizes: "192x192" }],
      },
      {
        name: "Calendar",
        short_name: "Calendar",
        url: "/app/calendar",
        icons: [{ src: "/icons/wyn-icon-192.png", sizes: "192x192" }],
      },
      {
        name: "Settings",
        short_name: "Settings",
        url: "/app/settings?s=app-offline",
        icons: [{ src: "/icons/wyn-icon-192.png", sizes: "192x192" }],
      },
    ],
  };
}
