// Mes idées en une seule liste (30/11/2026) : pastilles de tri, puis les cartes
// rangées par période (« Aujourd’hui », « Cette semaine », « Novembre 2026 »…).
// Les cartes sont dessinées par la page (renderItem) : ce fichier ne porte que
// la mise en page. Sorti de IdeasPage.tsx (taille gelée).
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { groupByPeriod, TIMELINE_FILTERS, type TimelineFilter } from "@/lib/ideas-timeline";

export function TimelineFilterChips({ value, counts, loading, onChange }: { value: TimelineFilter; counts: Record<TimelineFilter, number>; loading: boolean; onChange: (f: TimelineFilter) => void }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Que montrer ?">
      {TIMELINE_FILTERS.map((f) => (
        <button key={f.id} type="button" aria-pressed={value === f.id} data-testid={`ideas-filter-${f.id}`} onClick={() => onChange(f.id)}
          className={cn("rounded-pill border px-3.5 py-1.5 text-sm transition-colors",
            value === f.id ? "border-bordeaux bg-bordeaux text-white" : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground")}>
          {f.label}{!loading && <span className="ml-1.5 tabular-nums opacity-75">{counts[f.id]}</span>}
        </button>
      ))}
    </div>
  );
}

export function IdeasTimelineGrid<T extends { date: string }>({ items, limit, renderItem, onMore }: { items: T[]; limit: number; renderItem: (item: T, idx: number) => ReactNode; onMore: () => void }) {
  const groups = groupByPeriod(items.slice(0, limit));
  let idx = 0;
  return (
    <>
      <div className="space-y-6" data-testid="ideas-list">
        {groups.map((group) => (
          <section key={group.label} aria-label={group.label}>
            <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-muted-foreground">{group.label}</h2>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">
              {group.items.map((item) => renderItem(item, idx++))}
            </ul>
          </section>
        ))}
      </div>
      {items.length > limit && (
        <div className="mt-8 flex justify-center">
          <Button variant="outline" className="rounded-pill" data-testid="ideas-more" onClick={onMore}>
            Voir les plus anciens ({items.length - limit})
          </Button>
        </div>
      )}
    </>
  );
}
