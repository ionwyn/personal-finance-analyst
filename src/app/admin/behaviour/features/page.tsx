import { FeaturesView } from "@/components/features/behaviour/features-view";
import { PlatformOffPanel } from "@/components/features/behaviour/parts";
import { requirePagePermission } from "@/lib/access/page";
import { ask } from "@/lib/behaviour/ask";
import { periodOf, readFilters, type SearchParams } from "@/lib/behaviour/filters";

type Props = { searchParams: Promise<SearchParams> };

export default async function BehaviourFeaturesPage({ searchParams }: Props) {
  const { actor } = await requirePagePermission("analytics:read");
  const filters = readFilters(await searchParams);
  const { data, off } = await ask(actor.role, filters.dataset, "features", periodOf(filters));
  return off ? <PlatformOffPanel off={off} /> : <FeaturesView data={data} />;
}
