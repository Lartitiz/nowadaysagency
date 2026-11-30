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
