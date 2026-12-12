// Fil du récit continu photo et mixte, lu à voix haute (14/11/2026).
//
// Carrousel photo « fatigue synthétique » jugé « incompréhensible à voix haute,
// il ne se lit pas comme un livre, il n'y a pas de connexion » : six slides
// qui commencent chacune à froid (« Des analyses… », « Pour moi… », « Le
// lisse… », « Cette phrase… », « Pour moi… »), une slide 2 en revue de presse
// (« analyses de tendances relayées par… décrivent… on se lasserait »), une
// couverture abstraite et une fin « oui ou non ? ». Comparé à des carrousels
// qui se lisent jusqu'au bout (chaque slide appelle la suivante, une chose
// concrète avant l'idée, la personne qui parle d'elle) et à la fiche carrousel
// de la marque. Un fichier = une mission : consignes + mesure déterministe,
// branchées dans continuous-narrative.ts.

import { findCaptionCopiedSentences, findUnannouncedExampleDurations, emptyAnalysis } from "../_shared/redac-gate/carousel-analysis.ts";
import { buildFixInstructions, CAPTION_QUESTION_OUVERTE_FIX } from "../_shared/redac-gate/fix-instructions.ts";
import { sentencesOf } from "../_shared/redac-gate/text-utils.ts";
import { questionFermee } from "../_shared/questions-form.ts";
import { newsWriting } from "./variant-writing.ts";

/** Consigne du récit continu : un texte qui se dit d'une traite. */
export const RECIT_FIL_A_VOIX_HAUTE = `LU À VOIX HAUTE, ÇA S'ENCHAÎNE
Relis le texte comme si la personne le disait d'une traite à quelqu'un en face d'elle, de la couverture à la dernière slide. Chaque paragraphe, sauf le premier, s'accroche au précédent : le plus souvent il reprend ce que la slide d'avant vient de poser (un mot, un fait, « Cette phrase… », « Ce savon… »), parfois il commence par un petit mot de liaison de l'oral (« Et », « Mais », « Alors », « Parce que », « Du coup », « Et pourtant »). Au plus un paragraphe sur deux commence par un mot de liaison : à chaque slide, ça devient un tic. Jamais le même mot de liaison sur deux paragraphes qui se suivent, ni la même amorce d'opinion (« Pour moi », « Je pense que ») sur deux paragraphes. Un paragraphe qu'on pourrait déplacer ailleurs sans rien casser est mal relié : réécris-le. La couverture peut commencer une phrase que le premier paragraphe continue.
PART DE LA PERSONNE : quand les sources donnent sa réaction, sa position ou ce qu'elle dit à ses client·es, le texte part de là, avec sa voix, avant d'expliquer ; il ne s'ouvre ni sur une description de la vie du lecteur, ni sur une revue de presse.
CONCRET AVANT ABSTRAIT : une idée abstraite (la confiance, l'authenticité, la qualité) se montre d'abord par une chose concrète tirée des sources (une phrase type, un geste, un objet, une situation), puis s'explique. Nomme avec un mot simple l'émotion qui est en jeu dans le sujet (agacement, fatigue, gêne, soulagement) ; n'en prête aucune à la personne qu'elle n'a pas donnée.
COUVERTURE COMPRISE SEULE : lue hors du carrousel, l'accroche dit de quoi on parle et se dit comme une phrase à l'oral (une réaction, une position, une question qu'on poserait à quelqu'un) ; jamais une formule abstraite qu'on ne comprend qu'après avoir lu la suite.`;

/** Actu posée sur des slides : dite simplement, source courte, fin sans sondage. */
export const RECIT_ACTU_SUR_SLIDE = `ACTU DITE SIMPLEMENT : sur les slides, le fait se raconte avec des mots de tous les jours, comme on le dirait à quelqu'un (« Une étude dit que les gens lisent de moins en moins les longues légendes. »), sans tournure de revue de presse (« des analyses relayées par… décrivent… ») ; une seule réserve suffit quand la source la demande, sans empiler les conditionnels. Le nom de la source (média, étude, agence) va dans caption.body, jamais sur les slides.`;

const NEWS_SOURCE_VISIBLE = "conserve le fait déclencheur et sa source comme point d'entrée visible";

/** Consigne d'actu du récit continu : celle des autres parcours, source en
 * légende et question de fin dans caption.cta (relecture du 15/11/2026). */
export function narrativeNewsWriting(body: any): string {
  const news = newsWriting(body).trim()
    .replace(NEWS_SOURCE_VISIBLE, "conserve le fait déclencheur comme point d'entrée visible (sa source se nomme dans caption.body)");
  return `${news}\n${RECIT_ACTU_SUR_SLIDE}`;
}

/** Relecture du 15/11/2026 avec la méthode carrousel de la marque (création de
 * carrousel, rédaction, accroches) sur le carrousel « fatigue synthétique ». */
export const RECIT_RELECTURE_CARROUSEL = `RELU AVEC LA MÉTHODE CARROUSEL
COUVERTURE SANS LE MOT À LA MODE : quand le sujet part d'un mot nouveau, d'un terme de tendance ou du nom d'une étude, la couverture dit la situation avec des mots de tous les jours, compréhensible sans connaître ce mot ; le mot s'explique sur la slide suivante.
SOURCE EN LÉGENDE : aucun nom de média, d'étude, d'agence ou de rapport sur les slides ; la source se nomme dans caption.body. Seule exception : un chiffre garde collé à lui qui l'a compté (« 15 000 selon les syndicats »).
PAS DE TRIPLET : jamais trois éléments empilés dans une phrase (« les coulisses, les témoignages, la signature ») ; garde le plus parlant.
PAS DE SLOGAN EN CONTRASTE : ni « X, pas Y », ni « ce n'est pas X, c'est Y », ni « Pas X. Juste Y. » ; dis directement ce qui est.
UNE IMAGE, UNE FOIS : une image ou une comparaison, y compris celle qui formule l'angle, se dit une fois, sur une seule slide ; partout ailleurs, l'idée se dit avec des mots de tous les jours.
CHAQUE PHRASE SE COMPREND SEULE : quelqu'un qui ne connaît pas le sujet comprend chaque phrase à la première lecture, sans relire la précédente ; aucune devinette (« c'est pour ce qu'il dit des mots »), aucun « ce rythme », « ce constat » ou « ce déséquilibre » qui renvoie à une chose qu'on n'a pas dite clairement juste avant.
UNE OBJECTION, UNE PHRASE : un fait qui va contre la position (une lenteur, une procédure, « ça ne change rien ») et l'explication d'une procédure tiennent en une phrase ; s'ils occupent plusieurs paragraphes, ramène-les à une phrase et rends la place à la position.
PAS DE MAXIME POUR FINIR : le dernier paragraphe dit la position à la première personne, rattachée au cas ; jamais une sentence générale qui vaudrait pour n'importe quel sujet.
L'EXEMPLE DE LA DEMANDE RESTE : quand la demande donne un exemple concret (une scène, une phrase type, une comparaison, un exercice), il apparaît sur les slides avec ses mots ; c'est lui qui montre l'idée.
UNE SLIDE À GARDER : un paragraphe donne ce qu'on fait autrement, concrètement (une question à se poser, un geste, une phrase réécrite), dit pour qu'on l'enregistre et s'en resserve seul.
AUCUNE ÉMOTION PRÊTÉE : ce que le sujet fait à la personne (agacement, sourire, soulagement) ne s'écrit que si les sources le donnent ; sinon le texte part du fait ou de sa position.
DERNIÈRE SLIDE : elle rassemble, puis ouvre sur un regard plus large de la personne qui parle (au « je » quand la marque parle au « je »), sans morale qui ferme et sans question ; la question pour les commentaires va dans caption.cta. closing_aside : une petite ligne d'humour de 12 mots au plus, posée en petit sous la dernière slide, qui se comprend seule et renvoie au sujet ou à la couverture, une remarque et jamais un souvenir (aucun « j'ai… », « j'avais… », « on a… » : elle ne raconte rien que les sources ne donnent pas) ; laisse-la vide sur un sujet grave (violences, deuil, mineur·es) ou si rien de juste ne vient.`;

/** Mêmes règles pour le carrousel TEXTE (16/11/2026) : une slide au lieu d'un
 * paragraphe, et pas de petite ligne d'humour (le gabarit texte n'a pas de
 * place pour elle). La forme de l'appel en légende suit la chute tirée par index.ts. */
export const RELECTURE_CARROUSEL_TEXTE = RECIT_RELECTURE_CARROUSEL
  .replace("UNE SLIDE À GARDER : un paragraphe donne", "UNE SLIDE À GARDER : une slide donne")
  .replace(/ la question pour les commentaires va dans caption\.cta\. closing_aside : [^\n]*$/, " l'appel à commenter (une question, ou une invitation à raconter un cas, selon la chute de légende imposée) va dans caption.cta.");

/** Petite ligne d'humour de la dernière slide : gardée seulement courte. */
export function closingAside(v: unknown): string {
  const t = typeof v === "string" ? v.trim() : "";
  return t && t.split(/\s+/).length <= 14 && !t.includes("?") && !ASIDE_VECU.test(t) ? t : "";
}
/** Vécu au passé dans la petite ligne (essai du 26/11/2026 : « J'ai retourné pas mal de savons avant d'en fabriquer. », absent des sources) : la ligne est retirée, le texte reste. */
const ASIDE_VECU = /(?:^|[^\p{L}])(?:j[’']ai|j[’']avais|j[’']étais|nous avons|nous avions|on a|on avait)(?![\p{L}])/iu;

const OPINION_OPENERS = ["pour moi", "je pense que", "selon moi", "à mon avis", "personnellement"];
const LIAISONS = ["et", "mais", "alors", "parce", "du", "donc", "pourtant", "sauf"];

const norm = (s: string) =>
  s.toLowerCase().replace(/[«»"“”'’]/g, " ").replace(/\s+/g, " ").trim();

export interface ThreadDefects {
  /** Amorces d'opinion répétées : [amorce, numéros de paragraphes depuis 1]. */
  repeatedOpeners: { opener: string; paragraphs: number[] }[];
  /** Paragraphes (depuis 1) qui reprennent le mot de liaison du paragraphe précédent. */
  sameLiaison: number[];
  /** Le dernier paragraphe finit sur un sondage « oui ou non ? ». */
  yesNoEnding: boolean;
  /** Le dernier paragraphe finit sur une question (elle va dans caption.cta). */
  questionEnding: boolean;
  /** Paragraphes (depuis 1) avec un slogan « X, pas Y » / « Pas X. Juste Y ». */
  slogans: number[];
  /** Paragraphes (depuis 1) qui empilent trois éléments (triplet). */
  triplets: number[];
  /** Paragraphes (depuis 1) qui citent une source en revue de presse. */
  pressSources: number[];
  /** L'angle choisi cite des exemples entre « » et aucun n'est sur les slides. */
  missingExample: string[];
  /** Plus d'un paragraphe sur deux commence par un mot de liaison (essai du 26/11/2026). */
  liaisonTic?: boolean;
  /** Aucun paragraphe d'une seule phrase courte : toutes les slides ont le même poids. */
  flatRhythm?: boolean;
  /** Le premier paragraphe (slide 2) dépasse SLIDE2_LONG_WORDS mots. */
  heavySecond?: boolean;
}

/** Slide 2 : qui parle et la thèse, la raison vient après. */
export const SLIDE2_WORDS = 30;
export const SLIDE2_LONG_WORDS = SLIDE2_WORDS + 10;
/** Une « slide courte » : une seule phrase de SHORT_SLIDE_WORDS mots au plus. */
export const SHORT_SLIDE_WORDS = 14;
const wordsOf = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;
const isShortSlide = (p: unknown) => typeof p === "string" && wordsOf(p) > 0 && wordsOf(p) <= SHORT_SLIDE_WORDS && (p.trim().match(/[.!?…]+(?=\s|$)/g) || []).length <= 1;

/** Rythme et slide 2 du récit continu, mêmes mots dans la consigne et dans la réécriture. */
export const RECIT_RYTHME = `RYTHME (sauf liste, tutoriel, comparaison ou série de photos demandés) : les paragraphes n'ont pas tous le même poids. Au moins un paragraphe du milieu, deux quand le texte en compte six ou plus, tient en UNE seule phrase de ${SHORT_SLIDE_WORDS} mots au plus : la phrase qu'on retiendrait (« Alors mon visage, c'est ma façon de signer. »). Ce qui l'entourait passe dans le paragraphe voisin ou dans caption.body.
SLIDE 2 LÉGÈRE : le premier paragraphe tient en ${SLIDE2_WORDS} mots au plus. Il dit qui parle et pose la thèse ou le paradoxe ; la raison vient au paragraphe suivant.`;

/**
 * Exemples concrets de l'angle choisi : les passages entre « » de 2 à 14 mots
 * (essai réel du 15/11/2026 : « Prenez soin de vous » / « Piqûres de
 * moustiques ? » dans l'angle, absents des slides malgré la consigne).
 */
export function briefExamples(body: any): string[] {
  // Dans l'app, le brief d'une idée arrive dans deepening_answers (« Brief
  // éditorial choisi », src/lib/idea-brief-request.ts) et l'angle n'en garde que
  // le titre (coupé à 100 caractères par index.ts) : on lit les deux.
  const material = body?.deepening_answers && typeof body.deepening_answers === "object"
    ? body.deepening_answers["Brief éditorial choisi"] : undefined;
  const sources = [body?.editorial_angle, typeof material === "string" ? material.split("\n").slice(1).join("\n") : ""];
  const quotes = sources.filter((t): t is string => typeof t === "string")
    .flatMap((t) => [...t.matchAll(/«\s*([^»]+?)\s*»/g)].map((m) => m[1].trim()))
    .filter((q) => { const n = q.split(/\s+/).length; return n >= 2 && n <= 14; });
  return [...new Set(quotes)].slice(0, 8);
}

const longWords = (s: string) => norm(s).split(/[^\p{L}]+/u).filter((w) => w.length >= 5);

/** Un exemple compte comme repris si les deux tiers de ses mots longs sont sur les slides. */
function exampleKept(example: string, text: string): boolean {
  const words = longWords(example);
  if (!words.length) return text.includes(norm(example));
  const hits = words.filter((w) => text.includes(w)).length;
  return hits >= Math.max(1, Math.ceil((words.length * 2) / 3));
}

const SLOGAN = [
  /,\s*(?:et\s+)?pas\s+(?:[^\s,.;:!?]+\s+){0,2}[^\s,.;:!?]+\s*[.!?…]/,
  /\bce n est pas\b[^.!?;]*[,;:]\s*c est\b/,
  /(?:^|[.!?]\s+)pas\s[^.!?]*[.!?]\s*juste\b/,
];
// norm() remplace les apostrophes par des espaces : « l'idée » devient « l idée ».
const ART = "(?:les|des|la|le|l|une|un|vos|nos|ses|leurs|ces)";
const TRIPLET = new RegExp(`\\b${ART}\\s[^,.;:!?]{2,40},\\s*${ART}\\s[^,.;:!?]{2,40},\\s*(?:et\\s+)?${ART}\\s[^\\s,.;:!?]`);
const PRESS = /\b(?:relayée?s? par|publiée? par|d après (?:une|un|le|la|les) (?:étude|analyse|rapport|article|enquête)|selon (?:une|un|le|la|les|l) ?(?:étude|analyse|rapport|article|enquête|média|agence|cabinet))/;

/** Mesure déterministe du fil (aucun appel IA). */
export function narrativeThreadDefects(paragraphs: unknown[], examples: string[] = [], opts: { rhythm?: boolean } = {}): ThreadDefects {
  const texts = paragraphs.map((p) => (typeof p === "string" ? norm(p) : ""));
  const repeatedOpeners = OPINION_OPENERS.flatMap((opener) => {
    const hits = texts.flatMap((t, i) => (t.startsWith(opener) ? [i + 1] : []));
    return hits.length >= 2 ? [{ opener, paragraphs: hits }] : [];
  });
  const firstWord = (t: string) => t.split(/[\s,]/)[0] || "";
  const sameLiaison = texts.flatMap((t, i) => {
    const w = firstWord(t);
    return i > 0 && LIAISONS.includes(w) && firstWord(texts[i - 1]) === w ? [i + 1] : [];
  });
  const last = texts[texts.length - 1] || "";
  const where = (re: RegExp) => texts.flatMap((t, i) => re.test(t) ? [i + 1] : []);
  const slogans = texts.flatMap((t, i) => SLOGAN.some((re) => re.test(t)) ? [i + 1] : []);
  return {
    repeatedOpeners, sameLiaison,
    yesNoEnding: /oui ou non\s*\??\s*$/.test(last),
    questionEnding: /\?\s*$/.test(last),
    slogans, triplets: where(TRIPLET), pressSources: where(PRESS),
    missingExample: examples.length && !examples.some((e) => exampleKept(e, texts.join(" "))) ? examples : [],
    liaisonTic: texts.length >= 4 && texts.slice(1).filter((t) => LIAISONS.includes(firstWord(t))).length > Math.ceil((texts.length - 1) / 2),
    // Rythme : mesuré seulement quand l'appelant le demande (pas les listes, tutos, comparaisons, séries photo).
    flatRhythm: !!opts.rhythm && paragraphs.length >= 4 && !paragraphs.slice(0, -1).some(isShortSlide),
    heavySecond: !!opts.rhythm && typeof paragraphs[0] === "string" && wordsOf(paragraphs[0] as string) > SLIDE2_LONG_WORDS,
  };
}

export const threadDefectCount = (d: ThreadDefects) =>
  d.repeatedOpeners.reduce((n, r) => n + r.paragraphs.length - 1, 0) + d.sameLiaison.length +
  (d.questionEnding || d.yesNoEnding ? 1 : 0) + d.slogans.length + d.triplets.length + d.pressSources.length +
  (d.missingExample.length ? 1 : 0) + (d.liaisonTic ? 1 : 0) + (d.flatRhythm ? 1 : 0) + (d.heavySecond ? 1 : 0);

/** Consigne de réécriture ; chaîne vide quand le fil n'a pas de défaut mesuré. */
export function narrativeThreadFix(d: ThreadDefects): string {
  const asks = [
    ...d.repeatedOpeners.map((r) => `La même amorce « ${r.opener} » ouvre les paragraphes ${r.paragraphs.join(", ")} : garde-la une fois au plus et relie les autres au paragraphe précédent.`),
    d.sameLiaison.length ? `Le même mot de liaison ouvre deux paragraphes de suite (paragraphes ${d.sameLiaison.join(", ")}) : varie-le.` : "",
    d.yesNoEnding ? "La fin est un sondage « oui ou non ? » : termine sur la position défendue, sans question sur la slide ; une vraie question, sans « oui ou non », va dans caption.cta." : "",
    d.questionEnding && !d.yesNoEnding ? "La dernière slide finit sur une question : termine-la sur un regard plus large de la personne qui parle, et mets la question dans caption.cta." : "",
    d.slogans.length ? `Slogan en contraste (« X, pas Y », « ce n'est pas X, c'est Y », « Pas X. Juste Y. ») dans les paragraphes ${d.slogans.join(", ")} : dis directement ce qui est.` : "",
    d.triplets.length ? `Trois éléments empilés dans une phrase (paragraphes ${d.triplets.join(", ")}) : garde le plus parlant.` : "",
    d.missingExample.length ? `L'exemple concret de l'angle choisi manque sur les slides : reprends-le avec ses mots, c'est lui qui montre l'idée (${d.missingExample.slice(0, 4).map((e) => `« ${e} »`).join(", ")}).` : "",
    d.liaisonTic ? "Trop de paragraphes commencent par un mot de liaison (« Et », « Mais », « Alors », « Du coup »…) : gardes-en un sur deux au plus, et fais partir les autres d'un mot ou d'un fait que le paragraphe d'avant vient de poser." : "",
    d.flatRhythm ? `Tous les paragraphes ont le même poids : fais tenir un paragraphe du milieu (deux si le texte en compte six ou plus) en UNE seule phrase de ${SHORT_SLIDE_WORDS} mots au plus, la phrase qu'on retiendrait ; ce qui l'entourait passe dans le paragraphe voisin ou dans caption.body, sans perdre d'idée.` : "",
    d.heavySecond ? `Le premier paragraphe (slide 2) est trop chargé : ${SLIDE2_WORDS} mots au plus, il dit qui parle et pose la thèse ; la raison passe au paragraphe suivant.` : "",
    d.pressSources.length ? `Source citée en revue de presse sur une slide (paragraphes ${d.pressSources.join(", ")}) : dis le fait simplement et mets la source dans caption.body.` : "",
  ].filter(Boolean);
  return asks.length ? `Fil à voix haute : ${asks.join(" ")}` : "";
}

/** Exemples de l'angle nommés dès la première rédaction (essai réel du 15/11/2026 :
 * la consigne générale et la réécriture n'ont pas suffi). */
export function briefExamplesPrompt(examples: string[]): string {
  return examples.length
    ? `EXEMPLE À REPRENDRE SUR LES SLIDES : l'angle choisi montre son idée avec ${examples.map((e) => `« ${e} »`).join(", ")}. Reprends sur une slide au moins un de ces exemples avec ses mots (le plus parlant, ou la comparaison entière), en phrases courtes ; c'est lui qui rend l'idée concrète.`
    : "";
}

/** Reçu de la réécriture du fil : avant, après, gardée ou non, et pourquoi. */
export interface ThreadRewriteReceipt { before: number; after: number | null; accepted: boolean; reason: string; missing_example_before: boolean; missing_example_after: boolean | null; /** Défauts de légende (recopie, durée d'exemple, question fermée) avant et après. */ caption_before?: number; caption_after?: number | null }

// ─── Légende et durées d'exemple du récit continu (26/11/2026) ──────────────
// Les trois contrôles du carrousel texte (redac-gate) : sur le chemin photo et
// mixte la porte ne fait que mesurer (aucune correction), ils rejoignent donc
// la réécriture unique de continuous-narrative.ts.

export interface CaptionDefects {
  /** Phrases de la légende déjà écrites sur les slides (plus de la moitié, au moins 2). */
  copied: string[];
  /** Phrases qui donnent une durée en lettres absente des sources, sans l'annoncer comme exemple. */
  durations: string[];
  /** La question de caption.cta se répond par oui ou non. */
  closedQuestion: boolean;
}

/** Mesure sans IA. `allowedNumbers` absent : les durées ne sont pas mesurées. */
export function narrativeCaptionDefects(n: { hook: string; paragraphs: string[]; caption: { hook: string; body: string; cta: string } }, allowedNumbers?: Set<string>): CaptionDefects {
  const slides = [{ title: n.hook }, ...n.paragraphs.map((body) => ({ body }))];
  const all = [n.hook, ...n.paragraphs, n.caption.hook, n.caption.body, n.caption.cta].filter(Boolean).join("\n");
  const cta = String(n.caption.cta || "");
  return {
    copied: findCaptionCopiedSentences(n.caption, slides),
    durations: findUnannouncedExampleDurations(sentencesOf(all), allowedNumbers),
    closedQuestion: cta.includes("?") && questionFermee(cta),
  };
}

export const captionDefectCount = (d: CaptionDefects) => (d.copied.length ? 1 : 0) + d.durations.length + (d.closedQuestion ? 1 : 0);

/** Consigne de réécriture (phrases du redac-gate) ; chaîne vide sans défaut. */
export function narrativeCaptionFix(d: CaptionDefects): string {
  return [
    buildFixInstructions({ ...emptyAnalysis(), captionCopiedSentences: d.copied, exampleDurations: d.durations }),
    d.closedQuestion ? CAPTION_QUESTION_OUVERTE_FIX : "",
  ].filter(Boolean).join("\n");
}
