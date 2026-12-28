import type { Metadata, Viewport } from "next";
import { Figtree } from "next/font/google";
import { headers } from "next/headers";

import { Providers } from "@/components/providers";
import { getBaseUrl } from "@/lib/env";
import { PAGE_COLOR } from "@/styles/page-color";
import "@/app/globals.scss";

const figtree = Figtree({ subsets: ["latin"], variable: "--font-figtree" });

const TITLE = "WYN Financial — Banking and investing in one place";
const DESCRIPTION = "See every bank, card, and brokerage account in one read-only dashboard.";
const address = getBaseUrl();

export const metadata: Metadata = {
  // Whoever shows a link's picture needs its full address.
  metadataBase: URL.canParse(address) ? new URL(address) : undefined,
  title: { default: TITLE, template: "%s · WYN Financial" },
  description: DESCRIPTION,
  // The title, words and picture of a shared link come from the page itself.
  openGraph: { siteName: "WYN Financial", type: "website" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  /** Uses the whole screen of a phone. The bars keep clear of its rounded edges themselves. */
  viewportFit: "cover",
  /** The browser's own bars. `ThemeColor` keeps them right when someone picks a theme. */
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: PAGE_COLOR.dark },
    { media: "(prefers-color-scheme: light)", color: PAGE_COLOR.light },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Read the per-request nonce set by proxy. This also opts every route
  // into dynamic rendering, so the strict nonce-based CSP applies everywhere
  // (static prerenders can't carry a per-request nonce).
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <html lang="en" className={figtree.variable} suppressHydrationWarning>
      <body>
        <Providers nonce={nonce}>{children}</Providers>
      </body>
    </html>
  );
}
