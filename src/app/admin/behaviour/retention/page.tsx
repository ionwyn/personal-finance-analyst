import { RetentionView } from "@/components/features/behaviour/retention-view";
import { PlatformOffPanel } from "@/components/features/behaviour/parts";
import { requirePagePermission } from "@/lib/access/page";
import { ask } from "@/lib/behaviour/ask";
import { finishedPeriod, readFilters, type SearchParams } from "@/lib/behaviour/filters";

type Props = { searchParams: Promise<SearchParams> };

export default async function BehaviourRetentionPage({ searchParams }: Props) {
  const { actor } = await requirePagePermission("analytics:read");
  const filters = readFilters(await searchParams);
  const { data, off } = await ask(
    actor.role,
    filters.dataset,
    "retention",
    finishedPeriod(filters.days)
  );
  return off ? <PlatformOffPanel off={off} /> : <RetentionView data={data} />;
}
