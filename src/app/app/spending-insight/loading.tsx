import {
  KpiStripSkeleton,
  PageHeaderSkeleton,
  SkeletonPanel,
  SkeletonTable,
} from "@/components/shared/skeleton";

export default function Loading() {
  return (
    <>
      <PageHeaderSkeleton title="Spending Insight" />
      <KpiStripSkeleton />
      <div style={{ marginTop: 16 }}>
        <SkeletonPanel bodyClassName="flush">
          <SkeletonTable rows={10} cols={4} gridTemplate="1.2fr 2fr 90px 90px" />
        </SkeletonPanel>
      </div>
    </>
  );
}
