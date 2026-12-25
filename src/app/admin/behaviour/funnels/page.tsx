import { FunnelBuilder } from "@/components/features/behaviour/funnel-builder";
import { FunnelView } from "@/components/features/behaviour/funnel-view";
import { PlatformOffPanel } from "@/components/features/behaviour/parts";
import { requirePagePermission } from "@/lib/access/page";
import { ask } from "@/lib/behaviour/ask";
import { periodOf, readFilters, type SearchParams } from "@/lib/behaviour/filters";
import { parseStep, readSteps } from "@/lib/behaviour/funnels";

type Props = { searchParams: Promise<SearchParams> };

export default async function BehaviourFunnelsPage({ searchParams }: Props) {
  const { actor } = await requirePagePermission("analytics:read");
  const params = await searchParams;
  const filters = readFilters(params);
  const codes = readSteps(params.steps);
  const period = periodOf(filters);

  const [funnel, pages] = await Promise.all([
    ask(actor.role, filters.dataset, "funnel", {
      ...period,
      steps: codes.map((code) => parseStep(code)!),
      withinHours: 24,
    }),
    ask(actor.role, filters.dataset, "pages", period),
  ]);
  if (funnel.off) return <PlatformOffPanel off={funnel.off} />;
  return (
    <>
      <FunnelBuilder codes={codes} pages={(pages.data ?? []).map((page) => page.path)} />
      <FunnelView codes={codes} data={funnel.data} />
    </>
  );
}
