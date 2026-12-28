import {
  PageHeaderSkeleton,
  SkeletonLine,
  SkeletonPanel,
  SkeletonTable,
} from "@/components/shared/skeleton";

export default function Loading() {
  return (
    <>
      <PageHeaderSkeleton title="Search" actions={false} />
      <SkeletonLine width="100%" height={36} style={{ marginBottom: 16 }} />
      <SkeletonPanel bodyClassName="flush">
        <SkeletonTable rows={8} cols={4} gridTemplate="90px 1.4fr 1fr 90px" />
      </SkeletonPanel>
    </>
  );
}
