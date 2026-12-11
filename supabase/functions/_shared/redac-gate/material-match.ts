// Rapprochement de mots entre un sujet et une matière déjà donnée par la
// personne (26/11/2026, « matière vécue »). Fonctions pures, sans dépendance :
// le tri de _shared/lived-material.ts et les contrôles de testimony.ts
// utilisent la même mesure.

/**
 * Ligne qui sépare, dans la source des témoignages et du vécu, ce que la
 * personne a écrit pour CE contenu (avant) de la matière retrouvée dans ce
 * qu'elle avait écrit à une autre occasion (après). Avant la ligne, la règle
 * d'origine s'applique ; après, un vécu n'est accepté que s'il s'y retrouve.
 */
export const RETRIEVED_MATERIAL_MARK = "\nMATIÈRE VÉCUE RETROUVÉE (écrite par la personne à une autre occasion) :\n";

/** Sépare la source en [écrit pour ce contenu, matière retrouvée]. Son histoire (bloc ci-dessous) n'est dans aucun des deux. */
export function splitRetrievedMaterial(sourceText: string): [string, string] {
  const [rest] = splitOwnStory(sourceText);
  const i = rest.indexOf(RETRIEVED_MATERIAL_MARK);
  return i < 0 ? [rest, ""] : [rest.slice(0, i), rest.slice(i + RETRIEVED_MATERIAL_MARK.length)];
}

/**
 * Son histoire de marque (11/12/2026, audit du Loom du 30/11) : un carrousel
 * reprenait mot pour mot un passage vrai de sa fiche « histoire » (« Pendant dix
 * ans de marketing digital, j'ai vu… »), compté comme vécu inventé parce que
 * la fiche n'était pas dans la source du contrôle. Elle y entre dans un bloc
 * délimité, lu SEULEMENT par le contrôle des vécus au passé, avec un
 * rapprochement exigeant (supportedByStory). Les témoignages et les règles
 * juridiques ne la voient pas.
 */
export const OWN_STORY_START = "\n[SON HISTOIRE, POUR VÉRIFIER UN VÉCU SEULEMENT]\n";
export const OWN_STORY_END = "\n[FIN DE SON HISTOIRE]\n";

/** Ajoute son histoire à la source du contrôle ; vide = source inchangée. */
export function withOwnStory(sourceText: string, story: string): string {
  const clean = (story || "").replace(/\[(?:SON HISTOIRE|FIN DE SON HISTOIRE)[^\]]*\]/g, "").trim();
  return clean ? `${sourceText}${OWN_STORY_START}${clean}${OWN_STORY_END}` : sourceText;
}

/** Sépare la source en [tout sauf son histoire, son histoire]. */
export function splitOwnStory(sourceText: string): [string, string] {
  const start = sourceText.indexOf(OWN_STORY_START);
  if (start < 0) return [sourceText, ""];
  const from = start + OWN_STORY_START.length;
  const end = sourceText.indexOf(OWN_STORY_END, from);
  if (end < 0) return [sourceText.slice(0, start), sourceText.slice(from)];
  return [sourceText.slice(0, start) + "\n" + sourceText.slice(end + OWN_STORY_END.length), sourceText.slice(from, end)];
}

// Mots trop courants pour dire de quoi parle un texte (outils de la langue,
// mots du métier de toutes les clientes de l'outil).
const STOP = new Set(`alors apres assez aucun aucune aussi autre autres avant avec avoir beaucoup bien cela celle celles celui cette ceux chaque chez chose choses comme comment contre dans depuis deja demain donc dont elle elles encore enfin entre etait etaient etant ete etre faire fais fait faire faut fois font hier ici jamais juste leur leurs mais meme memes mieux moins moment notre nous parce parfois pendant personne peut peux plus plusieurs pour pourquoi pouvoir quand quel quelle quelles quels quelque quelques quoi rien sans sera serait sont sous souvent suis sujet sur tant tous tout toute toutes tres trop vais vers veut veux voici voila votre vous vraiment
instagram linkedin contenu contenus post posts carrousel carrousels reel reels story stories publication publications communication client cliente clientes clients annee annees jour jours semaine semaines mois temps gens facon maniere exemple question questions reponse reponses`.split(/\s+/));

/** Mots qui portent le sens, ramenés à une racine courte (« tarifs », « tarification » → « tarif »). */
export function significantStems(text: string): Set<string> {
  const out = new Set<string>();
  const plain = (text || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  for (const w of plain.match(/[a-z]{4,}/g) || []) {
    if (STOP.has(w)) continue;
    // « prix », « choix » : un mot court garde sa dernière lettre.
    const stripped = w.replace(/(?:es|s|x|e)$/, "");
    const base = stripped.length < 4 ? w : stripped;
    if (STOP.has(base)) continue;
    out.add(base.length > 5 ? base.slice(0, 5) : base);
  }
  return out;
}

/** Racines communes à deux ensembles. */
export function sharedStems(a: Set<string>, b: Set<string>): string[] {
  const out: string[] = [];
  for (const s of a) if (b.has(s)) out.push(s);
  return out;
}

/**
 * Un vécu repris de son histoire : au moins 4 racines communes ET 40 % des
 * racines du passage. Une histoire est longue : à 2 racines, presque tout
 * vécu inventé y trouverait deux mots (« projet », « marketing »).
 */
export function supportedByStory(passage: string, story: string): boolean {
  if (!story.trim()) return false;
  const own = significantStems(passage);
  const shared = sharedStems(own, significantStems(story)).length;
  return shared >= 4 && shared >= 0.4 * own.size;
}

/** Un passage du texte produit se retrouve-t-il dans la matière retrouvée ? (au moins 2 racines communes) */
export function supportedByMaterial(passage: string, material: string): boolean {
  if (!material.trim()) return false;
  return sharedStems(significantStems(passage), significantStems(material)).length >= 2;
}
