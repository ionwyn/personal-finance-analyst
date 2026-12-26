import { PlatformOffPanel } from "@/components/features/behaviour/parts";
import { SuggestionsView } from "@/components/features/behaviour/suggestions-view";
import { requirePagePermission } from "@/lib/access/page";
import { ask } from "@/lib/behaviour/ask";
import { loadExperiments } from "@/lib/behaviour/experiments";
import { periodOf, readFilters, type SearchParams, untilNow } from "@/lib/behaviour/filters";
import { parseStep } from "@/lib/behaviour/funnels";
import { findSuggestions, formSteps } from "@/lib/behaviour/suggestions";
import { getToolMethod } from "@/lib/telemetry/tips";

type Props = { searchParams: Promise<SearchParams> };

export default async function BehaviourSuggestionsPage({ searchParams }: Props) {
  const { actor } = await requirePagePermission("analytics:read");
  const filters = readFilters(await searchParams);
  const { role } = actor;
  const { dataset } = filters;
  const period = periodOf(filters);
  const now = untilNow();

  const [friction, leaving, nextTool, { experiments }, method] = await Promise.all([
    ask(role, dataset, "friction", period),
    ask(role, dataset, "leaving", now),
    ask(role, dataset, "nextTool", now),
    loadExperiments(role, dataset, now.to),
    dataset === "live" ? getToolMethod() : null,
  ]);
  if (friction.off) return <PlatformOffPanel off={friction.off} />;

  const forms = await Promise.all(
    friction.data.forms.map(async ({ form }) => {
      const steps = formSteps(form).map((code) => parseStep(code)!);
      const { data } = await ask(role, dataset, "funnel", { ...period, steps, withinHours: 24 });
      return data ? [{ form, funnel: data }] : [];
    })
  );
  return (
    <SuggestionsView
      suggestions={findSuggestions({ friction: friction.data, forms: forms.flat(), experiments })}
      leaving={leaving.data ?? null}
      nextTool={nextTool.data ?? null}
      method={method}
      filters={filters}
    />
  );
}
