// Référence gardée par code-health.mjs d'un lundi à l'autre (30/11/2026).
//
// Avant, la référence était réécrite à chaque passage, même quand la mesure
// empirait : une alerte 🔴 ne sonnait donc qu'UN lundi, puis la dégradation
// devenait « stable ». Vu sur zod le 30/11/2026 (référence montée de 49 à 51).
//
// Règle : une référence ne monte jamais toute seule. Elle suit la mesure quand
// ça s'améliore ; quand ça empire, elle reste, et la ligne reste 🔴 chaque lundi
// jusqu'à correction. Pour accepter une dégradation en connaissance de cause :
// `node e2e-visite/code-health.mjs --accepte` (jamais lancé par la routine).

export const TOLERANCE_DUPLICATION = 0.5;

export function depsEmpire(counts, prev) {
  return !!prev && (counts.critical > prev.critical || counts.high > prev.high);
}

export function duplicationEmpire(percentage, prevPct) {
  return prevPct != null && percentage - prevPct > TOLERANCE_DUPLICATION;
}

/** mesures : { deps, knip, dup, zodEdges } (null = étape sautée) → référence à écrire. */
export function prochaineReference(baseline, { deps, knip, dup, zodEdges }, { accepte = false, maintenant = new Date() } = {}) {
  const prevDeps = baseline?.deps;
  const prevPct = baseline?.duplication?.percentage;
  return {
    updatedAt: maintenant.toISOString(),
    deps: !deps ? prevDeps : !accepte && depsEmpire(deps.counts, prevDeps?.counts) ? prevDeps : { counts: deps.counts },
    knip: knip?.ok ? { newIssues: knip.newIssues } : baseline?.knip,
    // La duplication garde son point le plus bas : une hausse de 0,4 point par
    // semaine ne passait jamais le seuil d'une semaine sur l'autre.
    duplication: !dup
      ? baseline?.duplication
      : { percentage: accepte || prevPct == null ? dup.percentage : Math.min(prevPct, dup.percentage) },
    zodEdges: !zodEdges ? baseline?.zodEdges : accepte ? zodEdges.mesureReelle : zodEdges.mesure,
  };
}
