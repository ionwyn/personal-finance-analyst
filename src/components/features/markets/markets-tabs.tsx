import { TabLinks } from "@/components/shared/tab-links";

type TabKey = "overview" | "intel" | "insiders";

const TABS: { key: TabKey; href: string; label: string }[] = [
  { key: "overview", href: "/app/markets", label: "Overview" },
  { key: "intel", href: "/app/markets/intel", label: "Watch & Intel" },
  { key: "insiders", href: "/app/markets/insiders", label: "Insiders" },
];

export function MarketsTabs({ active }: { active: TabKey }) {
  return <TabLinks tabs={TABS} active={active} />;
}
