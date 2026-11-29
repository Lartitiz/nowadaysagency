// Vidéo LinkedIn (29/11/2026, suite de #2203) : le parcours du reel joué sur
// LinkedIn. Le script reste celui d'un reel ; seuls les MOTS changent. Sans ce
// bloc, l'IA écrivait « reel », « scroller » ou « story » dans ses conseils
// (« 1,7 sec pour décider de rester ou scroller. ») alors que la personne
// prépare une vidéo pour LinkedIn.

/** Vrai quand la demande de reel (accroches ou script) vient du canal LinkedIn. */
export function isLinkedInVideoRequest(body: unknown): boolean {
  return (body as { channel?: unknown } | null | undefined)?.channel === "linkedin";
}

/** Ajouté à la fin de la consigne des accroches et du script. */
export const LINKEDIN_VIDEO_WORDING = `

═══ CETTE VIDÉO SERA PUBLIÉE SUR LINKEDIN (prioritaire sur le reste de la consigne) ═══
La personne publie cette vidéo sur LinkedIn, pas sur Instagram. La forme du script ne change pas.
Dans TOUS les textes que tu écris (accroches, texte parlé, texte à l'écran, conseils "tip", conseil personnel, justifications, légende) :
- n'écris jamais « reel », « Reels », « Instagram », « story », « stories », « cover » ni « scroller » ;
- dis « vidéo », « ta vidéo », « LinkedIn », « le fil LinkedIn », « l'image de couverture », « passer à autre chose » ;
- ne propose jamais de repartager en story, de sticker, de son tendance ni de musique à ajouter dans une appli ;
- un conseil sur les premières secondes se dit par exemple : « Les 3 premières secondes décident si on reste. »
Les clés JSON et leurs valeurs techniques (noms de structure, de section, de format) restent exactement celles demandées plus haut.`;

/** La consigne, avec le bloc LinkedIn quand il s'applique (reel, accroches ou script). */
export function withLinkedInVideoWording<T extends string | null | undefined>(userPrompt: T, args: { isReel: boolean; step: string; body: unknown }): T | string {
  if (!userPrompt || !args.isReel || (args.step !== "hooks" && args.step !== "generate") || !isLinkedInVideoRequest(args.body)) return userPrompt;
  return userPrompt + LINKEDIN_VIDEO_WORDING;
}
