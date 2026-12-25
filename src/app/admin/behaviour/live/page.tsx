import { LiveView } from "@/components/features/behaviour/live-view";
import { PlatformOffPanel } from "@/components/features/behaviour/parts";
import { requirePagePermission } from "@/lib/access/page";
import { ask } from "@/lib/behaviour/ask";
import { readFilters, type SearchParams, untilNow } from "@/lib/behaviour/filters";

type Props = { searchParams: Promise<SearchParams> };

export default async function BehaviourLivePage({ searchParams }: Props) {
  const { actor } = await requirePagePermission("analytics:read");
  const { dataset } = readFilters(await searchParams);
  const now = untilNow();
  const { data, off } = await ask(actor.role, dataset, "live", now);
  return off ? <PlatformOffPanel off={off} /> : <LiveView data={data} now={now.to} />;
}
