import { JourneysView } from "@/components/features/behaviour/journeys-view";
import { PagePicker } from "@/components/features/behaviour/page-picker";
import { PlatformOffPanel } from "@/components/features/behaviour/parts";
import { requirePagePermission } from "@/lib/access/page";
import { ask } from "@/lib/behaviour/ask";
import { periodOf, readFilters, type SearchParams } from "@/lib/behaviour/filters";
import { normalizePath } from "@/lib/telemetry/contract/paths";

type Props = { searchParams: Promise<SearchParams> };

export default async function BehaviourJourneysPage({ searchParams }: Props) {
  const { actor } = await requirePagePermission("analytics:read");
  const params = await searchParams;
  const filters = readFilters(params);
  const path = typeof params.page === "string" ? normalizePath(params.page) : "/app";
  const period = periodOf(filters);

  const [journeys, pages] = await Promise.all([
    ask(actor.role, filters.dataset, "journeys", { ...period, path }),
    ask(actor.role, filters.dataset, "pages", period),
  ]);
  if (journeys.off) return <PlatformOffPanel off={journeys.off} />;
  return (
    <>
      <PagePicker path={path} pages={(pages.data ?? []).map((page) => page.path)} />
      <JourneysView data={journeys.data} />
    </>
  );
}
