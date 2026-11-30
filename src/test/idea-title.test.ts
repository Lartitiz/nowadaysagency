import { describe, it, expect } from "vitest";
import { titleFromText, repairCutTitle } from "@/lib/idea-title";
import { briefsWithoutTwin, twinBriefIds } from "@/lib/brief-twins";

const LONG = "« Si je ne le fais pas maintenant, je ne le ferai jamais »\nLa régularité commence le jour où l'on cesse d'attendre d'être prête pour publier enfin.";

describe("titre tiré d'un texte (30/11/2026)", () => {
  it("garde un texte court tel quel", () => {
    expect(titleFromText("  Mon sujet  ")).toBe("Mon sujet");
  });
  it("coupe un texte long après un mot entier, avec « … », sans dépasser 120", () => {
    const t = titleFromText(LONG);
    expect(t.length).toBeLessThanOrEqual(120);
    expect(t.endsWith("…")).toBe(true);
    expect(t).not.toMatch(/d'êtr…$/);
    expect(LONG.replace(/\s+/g, " ").startsWith(t.slice(0, -1))).toBe(true);
  });
});

describe("titres déjà coupés en plein mot par l'ancien code", () => {
  const old = LONG.slice(0, 120);
  it("finit sur un mot entier et « … »", () => {
    const r = repairCutTitle(old);
    expect(r.endsWith("d'attendre…")).toBe(true);
  });
  it("ne touche pas un titre d'une autre longueur ou qui finit proprement", () => {
    expect(repairCutTitle("Un titre court")).toBe("Un titre court");
    const clean = "x".repeat(119) + ".";
    expect(repairCutTitle(clean)).toBe(clean);
    expect(repairCutTitle(null)).toBe(null);
  });
  it("le brouillon mis de côté (« 📝 » devant) est aussi réparé", () => {
    expect(repairCutTitle(`📝 ${LONG.slice(0, 120)}`).endsWith("…")).toBe(true);
  });
});

describe("demande jumelle d'une fiche au titre coupé", () => {
  const briefs = [{ id: "b1", subject: LONG }, { id: "b2", subject: "Autre sujet" }];
  it("la fiche au titre coupé cache bien sa demande", () => {
    expect(briefsWithoutTwin(briefs, [titleFromText(LONG)]).map((b) => b.id)).toEqual(["b2"]);
    expect(briefsWithoutTwin(briefs, [repairCutTitle(LONG.slice(0, 120))]).map((b) => b.id)).toEqual(["b2"]);
    expect(twinBriefIds(briefs, titleFromText(LONG))).toEqual(["b1"]);
  });
  it("un titre très court ne cache pas un sujet qui commence pareil", () => {
    expect(briefsWithoutTwin([{ id: "b3", subject: "Mon offre de printemps 2027" }], ["Mon offre"]).map((b) => b.id)).toEqual(["b3"]);
  });
});
