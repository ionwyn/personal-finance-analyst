import { ExperimentsView } from "@/components/features/behaviour/experiments-view";
import { PlatformOffPanel } from "@/components/features/behaviour/parts";
import { requirePagePermission } from "@/lib/access/page";
import { can } from "@/lib/access/permissions";
import { loadExperiments } from "@/lib/behaviour/experiments";
import { readFilters, type SearchParams, untilNow } from "@/lib/behaviour/filters";

type Props = { searchParams: Promise<SearchParams> };

export default async function BehaviourExperimentsPage({ searchParams }: Props) {
  const { actor } = await requirePagePermission("analytics:read");
  const { dataset } = readFilters(await searchParams);
  const { to: now } = untilNow();
  const { experiments, off } = await loadExperiments(actor.role, dataset, now);
  return (
    <>
      {off ? <PlatformOffPanel off={off} /> : null}
      <ExperimentsView
        experiments={experiments}
        canManage={can(actor.role, "experiments:manage")}
        now={now}
      />
    </>
  );
}
