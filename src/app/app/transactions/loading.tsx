import {
  PageHeaderSkeleton,
  SkeletonLine,
  SkeletonPanel,
  SkeletonTable,
  SummaryBarSkeleton,
} from "@/components/shared/skeleton";

export default function Loading() {
  return (
    <>
      <PageHeaderSkeleton title="Transactions" />

      {/* Rows / Income / Spending / Net */}
      <SummaryBarSkeleton />

      {/* Filter toolbar */}
      <div style={{ margin: "14px 0" }}>
        <SkeletonLine width="100%" height={36} />
      </div>

      {/* Transaction table — Date / Merchant / Account / Category / Amount */}
      <SkeletonPanel title={false} bodyClassName="flush">
        <SkeletonTable rows={12} cols={5} gridTemplate="110px 1fr 1fr 1fr 130px" />
      </SkeletonPanel>
    </>
  );
}
