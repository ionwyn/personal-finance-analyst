import { PageHeaderSkeleton, SkeletonPanel, SkeletonTable } from "@/components/shared/skeleton";

export default function Loading() {
  return (
    <>
      <PageHeaderSkeleton title="Cycle history" />
      <SkeletonPanel title={false} bodyClassName="flush">
        <SkeletonTable rows={12} cols={7} />
      </SkeletonPanel>
    </>
  );
}
