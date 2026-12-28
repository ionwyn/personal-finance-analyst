import { PageHeaderSkeleton, SkeletonPanel, SkeletonText } from "@/components/shared/skeleton";

export default function Loading() {
  return (
    <>
      <PageHeaderSkeleton title="Habits" actions={false} />
      <SkeletonPanel>
        <SkeletonText lines={5} gap={14} />
      </SkeletonPanel>
      <SkeletonPanel>
        <SkeletonText lines={3} gap={14} />
      </SkeletonPanel>
    </>
  );
}
