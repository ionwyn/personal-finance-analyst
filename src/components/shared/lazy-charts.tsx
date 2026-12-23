"use client";

import dynamic from "next/dynamic";

// The charting library is about 115 KB. Loading it after the page means the numbers
// show up first; each placeholder keeps the chart's space so nothing jumps.
// Nothing is lost on the server: these charts can only draw once they know their width.

const Placeholder = ({ size = "100%" }: { size?: number | string }) => (
  <div aria-hidden style={{ width: size, height: size }} />
);

export const CashflowChart = dynamic(() => import("./charts").then((m) => m.CashflowChart), {
  ssr: false,
  loading: () => <Placeholder />,
});

export const BalanceChart = dynamic(() => import("./charts").then((m) => m.BalanceChart), {
  ssr: false,
  loading: () => <Placeholder />,
});

export const CategoryDonut = dynamic(() => import("./charts").then((m) => m.CategoryDonut), {
  ssr: false,
  loading: () => <Placeholder size={120} />,
});
