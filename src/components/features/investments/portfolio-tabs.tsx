import { TabLinks } from "@/components/shared/tab-links";

type TabKey = "overview" | "holdings" | "contribution" | "activity" | "performance";

const TABS: { key: TabKey; href: string; label: string }[] = [
  { key: "overview", href: "/app/portfolio", label: "Overview" },
  { key: "holdings", href: "/app/portfolio/holdings", label: "Holdings" },
  { key: "contribution", href: "/app/portfolio/contribution", label: "Contribution" },
  { key: "activity", href: "/app/portfolio/activity", label: "Activity" },
  { key: "performance", href: "/app/portfolio/performance", label: "Performance" },
];

export function PortfolioTabs({ active }: { active: TabKey }) {
  return <TabLinks tabs={TABS} active={active} />;
}
