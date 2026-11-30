// Mes idées en une seule liste (essai filmé du 30/11/2026) : les idées et les
// contenus au même endroit, du plus récent au plus ancien, rangés par période.
// Remplace les deux onglets « Idées à développer » / « Mes contenus » du
// 26/11/2026 et la mise en tête des idées du diagnostic (choix I8 du 18/10/2026).
import { getIdeaState, type IdeaStateInput } from "@/lib/idea-state";

export type TimelineFilter = "tout" | "idees" | "crees" | "calendrier";

export const TIMELINE_FILTERS: { id: TimelineFilter; label: string }[] = [
  { id: "tout", label: "Tout" },
  { id: "idees", label: "💡 Juste des idées" },
  { id: "crees", label: "✓ Déjà créés" },
  { id: "calendrier", label: "📅 Au calendrier" },
];

type IdeaLike = IdeaStateInput & { id: string; created_at?: string | null; updated_at?: string | null };
type BriefLike = { id: string; created_at?: string | null };

export type TimelineItem<I extends IdeaLike, B extends BriefLike> =
  | { kind: "idea"; idea: I; date: string }
  | { kind: "brief"; brief: B; date: string };

const time = (iso: string | null | undefined) => new Date(iso || "").getTime() || 0;

/** Toutes les idées et demandes commencées, la plus récente d'abord (dernière modification). */
export function buildTimeline<I extends IdeaLike, B extends BriefLike>(ideas: I[], briefs: B[]): TimelineItem<I, B>[] {
  const items: TimelineItem<I, B>[] = [
    ...ideas.map((idea) => ({ kind: "idea" as const, idea, date: idea.updated_at || idea.created_at || "" })),
    ...briefs.map((brief) => ({ kind: "brief" as const, brief, date: brief.created_at || "" })),
  ];
  return items.sort((a, b) => time(b.date) - time(a.date));
}

/** Une demande commencée compte comme « créé » : le contenu a été commencé dans Créer. */
export function matchesFilter<I extends IdeaLike, B extends BriefLike>(item: TimelineItem<I, B>, filter: TimelineFilter): boolean {
  if (filter === "tout") return true;
  if (item.kind === "brief") return filter === "crees";
  const state = getIdeaState(item.idea);
  if (filter === "idees") return state === "todo";
  if (filter === "crees") return state !== "todo";
  return state === "created" && !!item.idea.calendar_post_id;
}

export function filterCounts<I extends IdeaLike, B extends BriefLike>(items: TimelineItem<I, B>[]): Record<TimelineFilter, number> {
  const counts = { tout: 0, idees: 0, crees: 0, calendrier: 0 };
  for (const item of items) for (const f of TIMELINE_FILTERS) if (matchesFilter(item, f.id)) counts[f.id] += 1;
  return counts;
}

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/** Période d'une date : « Aujourd’hui », « Hier », « Cette semaine », puis le mois (« Octobre 2026 »). */
export function periodLabel(iso: string | null | undefined, now = new Date()): string {
  const d = new Date(iso || "");
  if (isNaN(d.getTime())) return "Plus ancien";
  const days = Math.round((dayStart(now) - dayStart(d)) / 86400000);
  if (days <= 0) return "Aujourd’hui";
  if (days === 1) return "Hier";
  if (days < 7) return "Cette semaine";
  const month = MONTHS[d.getMonth()];
  return `${month.charAt(0).toUpperCase()}${month.slice(1)} ${d.getFullYear()}`;
}

/** Regroupe une liste déjà triée par période, dans l'ordre. */
export function groupByPeriod<T extends { date: string }>(items: T[], now = new Date()): { label: string; items: T[] }[] {
  const groups: { label: string; items: T[] }[] = [];
  for (const item of items) {
    const label = periodLabel(item.date, now);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(item);
    else groups.push({ label, items: [item] });
  }
  return groups;
}

/** Filtre lu dans l'adresse. Les anciens liens (`vue=`, `etat=`) ouvrent la liste entière. */
export function filterFromParam(value: string | null): TimelineFilter {
  return TIMELINE_FILTERS.some((f) => f.id === value) ? (value as TimelineFilter) : "tout";
}
