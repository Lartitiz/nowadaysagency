/** Question unique du newsjacking quand on passe les questions : seule source
 *  du vécu de terrain, que l'IA n'a pas le droit d'inventer. Repli quand ni
 *  question reliée ni titre d'actu ne sont connus. */
export const NEWSJACKING_FIELD_QUESTION = "Quand tu parles de ce sujet, qu'est-ce qu'on te répond, et qu'est-ce que tu sens derrière ?";

/** Ligne du contexte d'actu qui porte la question écrite avec l'angle (newsjacking-angles). */
export const FIELD_QUESTION_LABEL = "Question à te poser : ";

/**
 * La question posée quand elle lance sans répondre, RELIÉE à l'actu choisie
 * (Loom du 30/11/2026 : « qu'est-ce qu'on te répond… » ne collait pas à une
 * pétition contre une chaîne de télé). D'abord celle écrite avec l'angle, sinon
 * une question qui nomme l'actu, sinon la phrase générale.
 */
export function newsjackingFieldQuestion(context: string | null | undefined): string {
  const lignes = (context || "").split("\n");
  const ecrite = lignes.find((l) => l.startsWith(FIELD_QUESTION_LABEL))?.slice(FIELD_QUESTION_LABEL.length).trim();
  if (ecrite && ecrite.length >= 15 && ecrite.endsWith("?")) return ecrite;
  const titre = lignes.find((l) => l.startsWith("ACTUALITÉ : "))?.slice("ACTUALITÉ : ".length).trim().replace(/[.!?…]+$/, "");
  if (titre) {
    const court = titre.length > 90 ? `${titre.slice(0, 90).replace(/\s+\S*$/, "")}…` : titre;
    return `Quand tu as vu passer « ${court} », qu'est-ce que ça t'a fait, et qu'est-ce que tu en vois autour de toi ?`;
  }
  return NEWSJACKING_FIELD_QUESTION;
}
