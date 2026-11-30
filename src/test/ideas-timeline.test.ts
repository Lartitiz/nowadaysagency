import { describe, it, expect } from "vitest";
import { buildTimeline, matchesFilter, filterCounts, periodLabel, groupByPeriod, filterFromParam } from "@/lib/ideas-timeline";

const idea = (id: string, extra: Record<string, unknown> = {}) => ({ id, titre: id, status: "to_explore", calendar_post_id: null, created_at: "2026-10-01T10:00:00Z", updated_at: null, ...extra });

describe("Mes idées en une seule liste (30/11/2026)", () => {
  const ideas = [
    idea("vieille-idee", { updated_at: "2026-10-02T10:00:00Z" }),
    idea("diag", { source_module: "diagnostic", created_at: "2026-09-01T10:00:00Z" }),
    idea("au-cal", { status: "planned", calendar_post_id: "p1", updated_at: "2026-11-30T09:00:00Z" }),
    idea("ecrit", { has_content: true, updated_at: "2026-11-29T09:00:00Z" }),
    idea("orphelin", { status: "planned", planned_date: "2026-12-09", updated_at: "2026-11-28T09:00:00Z" }),
  ];
  const briefs = [{ id: "b", subject: "Sujet commencé", created_at: "2026-11-30T08:00:00Z" }];
  const items = buildTimeline(ideas, briefs);

  it("tout est rangé du plus récent au plus ancien, idées du diagnostic comprises", () => {
    expect(items.map((i) => i.kind === "idea" ? i.idea.id : i.brief.id)).toEqual(["au-cal", "b", "ecrit", "orphelin", "vieille-idee", "diag"]);
  });

  it("les pastilles comptent juste", () => {
    expect(filterCounts(items)).toEqual({ tout: 6, idees: 3, crees: 3, calendrier: 1 });
    const ids = (f: Parameters<typeof matchesFilter>[1]) => items.filter((i) => matchesFilter(i, f)).map((i) => i.kind === "idea" ? i.idea.id : i.brief.id);
    expect(ids("idees")).toEqual(["orphelin", "vieille-idee", "diag"]);
    expect(ids("calendrier")).toEqual(["au-cal"]);
  });

  it("une idée sortie du calendrier n'est plus comptée « au calendrier »", () => {
    expect(matchesFilter({ kind: "idea", idea: idea("x", { status: "planned", planned_date: "2026-12-09" }), date: "" }, "calendrier")).toBe(false);
  });

  it("périodes : aujourd'hui, hier, cette semaine, puis le mois", () => {
    const now = new Date(2026, 10, 30, 12);
    expect(periodLabel(new Date(2026, 10, 30, 8).toISOString(), now)).toBe("Aujourd’hui");
    expect(periodLabel(new Date(2026, 10, 29, 8).toISOString(), now)).toBe("Hier");
    expect(periodLabel(new Date(2026, 10, 26, 8).toISOString(), now)).toBe("Cette semaine");
    expect(periodLabel(new Date(2026, 9, 2, 8).toISOString(), now)).toBe("Octobre 2026");
    expect(groupByPeriod([{ date: new Date(2026, 10, 30).toISOString() }, { date: new Date(2026, 10, 30, 1).toISOString() }, { date: new Date(2026, 9, 2).toISOString() }], now).map((g) => [g.label, g.items.length])).toEqual([["Aujourd’hui", 2], ["Octobre 2026", 1]]);
  });

  it("les anciens liens ouvrent la liste entière", () => {
    expect(filterFromParam(null)).toBe("tout");
    expect(filterFromParam("contenus")).toBe("tout");
    expect(filterFromParam("calendrier")).toBe("calendrier");
  });
});
