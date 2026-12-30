"use client";

import { ThemeProvider } from "next-themes";

import { ConfirmIdentityProvider } from "@/components/actions/confirm-identity";
import { MessagesProvider } from "@/components/actions/messages";
import { PlaidLinkProvider } from "@/components/actions/plaid-link-button";
import { ThemeColor } from "@/components/layout/theme-color";
import { PwaRegistrar } from "@/components/pwa/pwa-registrar";

export function Providers({ children, nonce }: { children: React.ReactNode; nonce?: string }) {
  return (
    <ThemeProvider
      attribute="data-theme"
      defaultTheme="system"
      enableSystem
      storageKey="td-theme"
      nonce={nonce}
    >
      <ThemeColor />
      <MessagesProvider>
        <ConfirmIdentityProvider>
          <PlaidLinkProvider>
            <PwaRegistrar />
            {children}
          </PlaidLinkProvider>
        </ConfirmIdentityProvider>
      </MessagesProvider>
    </ThemeProvider>
  );
}
