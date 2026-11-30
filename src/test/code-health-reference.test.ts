import { describe, it, expect } from "vitest";
// Référence du bilan de santé du code (e2e-visite/code-health.mjs), 30/11/2026.
import { depsEmpire, duplicationEmpire, prochaineReference } from "../../e2e-visite/code-health-reference.mjs";

const compte = (critical: number, high: number, moderate = 12, low = 2) => ({ counts: { critical, high, moderate, low } });
const ref = { deps: compte(0, 0), knip: { newIssues: 0 }, duplication: { percentage: 3.68 }, zodEdges: { fichiersVulnerables: 48, versionsVulnerables: ["3.22.4"] } };
const zod = (n: number, empire: boolean) => ({ mesure: empire ? ref.zodEdges : { fichiersVulnerables: n, versionsVulnerables: ["3.22.4"] }, mesureReelle: { fichiersVulnerables: n, versionsVulnerables: ["3.22.4"] } });

describe("référence du bilan de santé du code", () => {
  it("une faille haute en plus : la référence reste, l'alerte sonne encore le lundi suivant", () => {
    const pire = { deps: compte(0, 1), knip: { ok: true, newIssues: 0 }, dup: { percentage: 3.7 }, zodEdges: zod(48, false) };
    const suivante = prochaineReference(ref, pire);
    expect(suivante.deps).toEqual(ref.deps);
    expect(depsEmpire(pire.deps.counts, suivante.deps.counts)).toBe(true);
  });

  it("la duplication garde son point le plus bas : une hausse lente finit par sonner", () => {
    let r: any = ref;
    for (const pct of [4.0, 4.1]) r = prochaineReference(r, { deps: compte(0, 0), knip: null, dup: { percentage: pct }, zodEdges: null });
    expect(r.duplication.percentage).toBe(3.68);
    expect(duplicationEmpire(4.3, r.duplication.percentage)).toBe(true);
    expect(prochaineReference(r, { deps: null, knip: null, dup: { percentage: 3.2 }, zodEdges: null }).duplication.percentage).toBe(3.2);
  });

  it("une amélioration fait descendre la référence ; une étape sautée la garde", () => {
    const base = { ...ref, deps: compte(1, 2) };
    expect(prochaineReference(base, { deps: compte(0, 2), knip: null, dup: null, zodEdges: null }).deps).toEqual(compte(0, 2));
    const sautee = prochaineReference(base, { deps: null, knip: null, dup: null, zodEdges: null });
    expect(sautee.deps).toEqual(base.deps);
    expect(sautee.duplication).toEqual(base.duplication);
    expect(sautee.zodEdges).toEqual(base.zodEdges);
  });

  it("--accepte prend la mesure du jour, zod compris ; sans lui la référence zod reste", () => {
    const pire = { deps: compte(0, 1), knip: null, dup: { percentage: 4.5 }, zodEdges: zod(50, true) };
    expect(prochaineReference(ref, pire).zodEdges.fichiersVulnerables).toBe(48);
    const acceptee = prochaineReference(ref, pire, { accepte: true });
    expect(acceptee.deps).toEqual(compte(0, 1));
    expect(acceptee.duplication.percentage).toBe(4.5);
    expect(acceptee.zodEdges.fichiersVulnerables).toBe(50);
  });

  it("première mesure : tout sert de référence", () => {
    const r = prochaineReference(null, { deps: compte(0, 3), knip: { ok: true, newIssues: 0 }, dup: { percentage: 5 }, zodEdges: zod(48, false) });
    expect(r.deps).toEqual(compte(0, 3));
    expect(r.duplication.percentage).toBe(5);
  });
});
