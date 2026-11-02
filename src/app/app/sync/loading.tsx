import {
  PageHeaderSkeleton,
  SkeletonLine,
  SkeletonPanel,
  SkeletonTable,
} from "@/components/shared/skeleton";

export default function Loading() {
  return (
    <>
      <PageHeaderSkeleton />

      {/* Summary bar — Overall / Attention / Success rate / Last sync */}
      <div className="summary-bar" aria-busy="true">
        {Array.from({ length: 4 }).map((_, i) => (
          <div className="cell" key={i}>
            <SkeletonLine width={60} height={10} />
            <SkeletonLine width={88} height={18} style={{ marginTop: 8 }} />
          </div>
        ))}
      </div>

      <SkeletonPanel title={false} bodyClassName="flush">
        <SkeletonTable rows={4} cols={6} gridTemplate="1.4fr 110px 90px 150px 70px 1fr" />
      </SkeletonPanel>
    </>
  );
}
