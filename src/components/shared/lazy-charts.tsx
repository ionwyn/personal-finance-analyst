"use client";

import dynamic from "next/dynamic";

// The charting library is about 115 KB. Loading it after the page means the numbers
// show up first; each placeholder keeps the chart's space so nothing jumps.
// Nothing is lost on the server: these charts can only draw once they know their width.

const Placeholder = () => <div aria-hidden style={{ width: "100%", height: "100%" }} />;

export const CashflowChart = dynamic(() => import("./charts").then((m) => m.CashflowChart), {
  ssr: false,
  loading: () => <Placeholder />,
});

export const BalanceChart = dynamic(() => import("./charts").then((m) => m.BalanceChart), {
  ssr: false,
  loading: () => <Placeholder />,
});
