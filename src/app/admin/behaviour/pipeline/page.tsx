import { PlatformOffPanel } from "@/components/features/behaviour/parts";
import { type OutboxStatus, PipelineView } from "@/components/features/behaviour/pipeline-view";
import { requirePagePermission } from "@/lib/access/page";
import { ask } from "@/lib/behaviour/ask";
import { readFilters, type SearchParams, untilNow } from "@/lib/behaviour/filters";
import { getOutboxStatus } from "@/lib/behaviour/outbox";

type Props = { searchParams: Promise<SearchParams> };

export default async function BehaviourPipelinePage({ searchParams }: Props) {
  const { actor } = await requirePagePermission("analytics:read");
  const { dataset } = readFilters(await searchParams);
  const [{ data, off }, outbox] = await Promise.all([
    ask(actor.role, dataset, "pipeline", untilNow()),
    dataset === "live" ? getOutboxStatus() : Promise.resolve<OutboxStatus | null>(null),
  ]);
  return off ? <PlatformOffPanel off={off} /> : <PipelineView data={data} outbox={outbox} />;
}
