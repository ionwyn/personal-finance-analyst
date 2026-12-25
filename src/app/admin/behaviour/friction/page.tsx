import { FrictionView } from "@/components/features/behaviour/friction-view";
import { PlatformOffPanel } from "@/components/features/behaviour/parts";
import { requirePagePermission } from "@/lib/access/page";
import { ask } from "@/lib/behaviour/ask";
import { periodOf, readFilters, type SearchParams } from "@/lib/behaviour/filters";

type Props = { searchParams: Promise<SearchParams> };

export default async function BehaviourFrictionPage({ searchParams }: Props) {
  const { actor } = await requirePagePermission("analytics:read");
  const filters = readFilters(await searchParams);
  const { data, off } = await ask(actor.role, filters.dataset, "friction", periodOf(filters));
  return off ? <PlatformOffPanel off={off} /> : <FrictionView data={data} />;
}
