import {
  PageHeaderSkeleton,
  SkeletonPanel,
  SkeletonTable,
  SummaryBarSkeleton,
} from "@/components/shared/skeleton";

export default function Loading() {
  return (
    <>
      <PageHeaderSkeleton title="Accounts" />
      <SummaryBarSkeleton />
      {[3, 4].map((accounts) => (
        <SkeletonPanel key={accounts} bodyClassName="flush">
          <SkeletonTable rows={accounts} cols={3} gridTemplate="1fr 120px 120px" />
        </SkeletonPanel>
      ))}
    </>
  );
}
