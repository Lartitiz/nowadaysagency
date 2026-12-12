import { describe, it, expect } from "vitest";
// Sonde du lundi « fusionné mais pas publié » (e2e-visite/publication-retard.mjs), 12/12/2026.
import { rapport, fichierPrincipal, SEUIL_JOURS } from "../../e2e-visite/publication-retard.mjs";

const J = 86_400_000;
const maintenant = Date.parse("2026-12-11T22:00:00+01:00");

describe("sonde fusionné mais pas publié", () => {
  it("lit le fichier principal d'une page", () => {
    expect(fichierPrincipal('<script type="module" src="/assets/index-BmWpR9_c.js"></script>')).toBe("index-BmWpR9_c.js");
    expect(fichierPrincipal("<html></html>")).toBeNull();
  });

  it("même fichier en ligne et en local : à jour", () => {
    const r = rapport({ enLigne: "index-a.js", local: "index-a.js", commitsEnAttente: null, dernierFront: null, maintenant });
    expect(r.verdict).toBe("OK");
    expect(r.lignes[1]).toContain("✅ à jour");
  });

  it("le cas du 11/12/2026 : 10 jours de fusions pas en ligne passent au 🟠", () => {
    const commitsEnAttente = [
      { sha: "806ca71fa0", date: maintenant - 0.1 * J },
      { sha: "e9dada72c0", date: maintenant - 10.5 * J },
    ];
    const r = rapport({ enLigne: "index-vieux.js", local: "index-neuf.js", commitsEnAttente, dernierFront: null, maintenant });
    expect(r.verdict).toBe("RETARD");
    expect(r.joursAttente).toBe(10);
    expect(r.lignes[1]).toMatch(/^ {3}🟠 2 commit\(s\).*10 j \(e9dada72c\).*Publish/);
  });

  it(`une fusion de moins de ${SEUIL_JOURS} jours qui attend : pas d'alerte`, () => {
    const r = rapport({ enLigne: "a.js", local: "b.js", commitsEnAttente: [{ sha: "x".repeat(9), date: maintenant - 2 * J }], dernierFront: null, maintenant });
    expect(r.verdict).toBe("OK");
    expect(r.lignes[1]).toContain("✅");
  });

  it("dernier publié inconnu : l'âge du dernier commit du front sert de minimum", () => {
    const r = rapport({ enLigne: "a.js", local: "b.js", commitsEnAttente: null, dernierFront: { sha: "y".repeat(9), date: maintenant - 5 * J }, maintenant });
    expect(r.verdict).toBe("RETARD");
    expect(r.lignes[1]).toContain("au moins 5 j");
  });

  it("site ou build illisible : non mesuré, jamais ✅", () => {
    for (const e of [{ enLigne: null, local: "a.js" }, { enLigne: "a.js", local: null }]) {
      const r = rapport({ ...e, commitsEnAttente: null, dernierFront: null, maintenant });
      expect(r.verdict).toBe("NON_MESURE");
      expect(r.lignes.join(" ")).not.toContain("✅");
    }
  });
});
