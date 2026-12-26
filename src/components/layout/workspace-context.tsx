"use client";

import { createContext, useContext, type ReactNode } from "react";

const BrokerageContext = createContext(false);

export function BrokerageProvider({
  allowed,
  children,
}: {
  allowed: boolean;
  children: ReactNode;
}) {
  return <BrokerageContext value={allowed}>{children}</BrokerageContext>;
}

/** Whether this workspace may link and sync brokerages. The server checks it again. */
export const useBrokerageAllowed = () => useContext(BrokerageContext);
