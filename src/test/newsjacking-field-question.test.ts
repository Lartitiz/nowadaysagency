import { describe, expect, it } from "vitest";
import { FIELD_QUESTION_LABEL, NEWSJACKING_FIELD_QUESTION, newsjackingFieldQuestion } from "@/lib/field-question";

// Loom du 30/11/2026 : la question de secours de l'étape Précisions doit parler
// de l'actu choisie, pas de « ce sujet » en général.
const ctx = (extra = "") => `ACTUALITÉ : Une pétition contre CNews dépasse 200 000 signatures.\nSource : Le Monde\nRésumé : R\n\nANGLE CHOISI :\nHook : H${extra}`;

describe("question de secours reliée à l'actu", () => {
  it("prend la question écrite avec l'angle", () => {
    const q = "Qu'est-ce que cette pétition contre CNews te dit de la parole publique que défendent tes clientes ?";
    expect(newsjackingFieldQuestion(ctx(`\n${FIELD_QUESTION_LABEL}${q}`))).toBe(q);
  });
  it("sinon nomme l'actu (titre sans point final)", () => {
    expect(newsjackingFieldQuestion(ctx())).toBe("Quand tu as vu passer « Une pétition contre CNews dépasse 200 000 signatures », qu'est-ce que ça t'a fait, et qu'est-ce que tu en vois autour de toi ?");
  });
  it("coupe un titre très long au mot, et garde la phrase générale sans contexte", () => {
    const long = newsjackingFieldQuestion(`ACTUALITÉ : ${"mot ".repeat(40)}`);
    expect(long).toContain("mot… »");
    expect(newsjackingFieldQuestion(null)).toBe(NEWSJACKING_FIELD_QUESTION);
    expect(newsjackingFieldQuestion(ctx(`\n${FIELD_QUESTION_LABEL}trop court`))).toContain("Quand tu as vu passer");
  });
});

import { nouvellesActusSecteur } from "@/components/creer/ChercherSecteurBouton";
import { contexteActu, type Actu } from "@/components/creer/newsjacking-config";

describe("« Chercher dans mon secteur » et contexte d'actu", () => {
  const actu = (titre: string, type: "globale" | "niche", url: string) => ({ titre, type, source_url: url, resume: "R", source: "S", pertinence: "P" }) as unknown as Actu;
  it("n'ajoute que des actus de secteur pas encore affichées", () => {
    const avant = [actu("A", "globale", "https://m.fr/a")];
    const recues = [actu("A bis", "niche", "https://M.fr/a"), actu("B", "niche", "https://m.fr/b"), actu("C", "globale", "https://m.fr/c")];
    expect(nouvellesActusSecteur(avant, recues).map((a) => a.titre)).toEqual(["B"]);
    expect(nouvellesActusSecteur(avant, null)).toEqual([]);
  });
  it("le contexte porte la question écrite avec l'angle, relue par l'étape Précisions", () => {
    const q = "Qu'est-ce que cette pétition te dit de ton métier ?";
    const ctx = contexteActu(actu("Pétition", "globale", "u"), { vehicule: "v", hook: "h", description: "d", format_suggere: "post", question: q });
    expect(newsjackingFieldQuestion(ctx)).toBe(q);
    expect(contexteActu(actu("Pétition", "globale", "u"), { vehicule: "v", hook: "h", description: "d", format_suggere: "post" })).not.toContain(FIELD_QUESTION_LABEL);
  });
});
