import {
  SkeletonChart,
  SkeletonLine,
  SkeletonPanel,
  SkeletonTable,
} from "@/components/shared/skeleton";

// One per panel, as tall as the panel usually is, so that little moves when it arrives.

export const CashflowSkeleton = () => (
  <SkeletonPanel bodyStyle={{ height: 240 }}>
    <SkeletonChart variant="bar" />
  </SkeletonPanel>
);

export const NetWorthSkeleton = () => (
  <SkeletonPanel bodyStyle={{ height: 200 }}>
    <SkeletonChart variant="area" />
  </SkeletonPanel>
);

export const RecentTransactionsSkeleton = () => (
  <SkeletonPanel bodyClassName="flush">
    <SkeletonTable rows={10} cols={5} gridTemplate="80px 1.4fr 1fr 1fr 90px" />
  </SkeletonPanel>
);

export const InvestmentsSkeleton = () => <SkeletonPanel bodyStyle={{ height: 224 }} />;

export const CategoriesSkeleton = () => (
  <SkeletonPanel bodyClassName="flush">
    <SkeletonLine width="calc(100% - 32px)" style={{ margin: "14px 16px 10px" }} />
    <SkeletonTable rows={8} cols={3} gridTemplate="1fr 50px 80px" />
  </SkeletonPanel>
);

export const InsightsSkeleton = () => (
  <SkeletonPanel bodyClassName="flush">
    <SkeletonTable rows={5} cols={2} />
  </SkeletonPanel>
);
