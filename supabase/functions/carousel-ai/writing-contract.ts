import { COMMON, WRITE } from "../_shared/carousel-editorial-contract.ts";
import { COVER_WRITING } from "../_shared/carousel-cover.ts";
import { LIVED_CASE_FIRST, NEWS_FEELING_FIRST, type CaseMode } from "../_shared/lived-case.ts";
import { VOIX_ORALE, VOIX_ORALE_LINKEDIN } from "../_shared/socle.ts";
import { SYSTEM_CACHE_BREAK } from "../_shared/system-cache.ts";
/** Carousel-specific writing policy. Layout contracts remain in the variant builders. */
export const CAROUSEL_WRITING_VERSION = "fil-v14-objection-courte";

export const CAROUSEL_FACTS = `CHIFFRES ET FIGURES : conserve le lien entre une quantité et ce qu'elle mesure. Un chiffre ou une durée d'illustration que les sources ne donnent pas (en chiffres ou en lettres) s'annonce comme un exemple dans la même phrase (« par exemple », « imaginons ») ; présenté comme un fait, il ne s'écrit pas. Un nombre présent dans le brief n'autorise pas un autre fait portant le même nombre. Si tu reformules une même donnée sous une autre unité, annonce cette relation sans faire croire à une seconde preuve. Une image ou une comparaison peut rester si elle éclaire le sujet et qu'une personne qui ne connaît rien au sujet la comprend seule ; elle se dit une fois, sur une seule slide, et ne se reprend pas d'une slide à l'autre (« notre propre micro », puis « les petits micros », puis « votre micro est plus petit ») ; n'en introduis pas pour donner du poids à la conclusion.`;

// ─── Phrases du fil partagées avec le récit continu photo et mixte (26/11/2026) ───
// Une seule source : CAROUSEL_CONTINUITY les reprend telles quelles, et
// continuous-narrative.ts les relit pour un texte court posé sur photo.

/** Test d'envoi silencieux et moteur du contenu (sortir du cercle / lien). */
export const FIL_TEST_ENVOI = `Avant de fixer ce fil, demande-toi en silence à qui précisément on aurait envie d'envoyer ce carrousel, et pourquoi (« ça parle pour moi », « c'est tellement toi », « il faut que tu saches »). Si rien ne vient, resserre l'angle sur ce que la matière a de plus précis au lieu d'écrire un contenu général. Lis aussi dans la matière ce que vise le contenu : une thèse ou un test appuyé sur une preuve fournie parle d'abord à des personnes qui ne connaissent pas le compte (la couverture nomme une situation qu'elles reconnaissent, la preuve se montre tôt) ; un vécu ou un aveu parle d'abord à celles qui la suivent (la couverture peut partir de son histoire, la question de la légende porte sur la vie de la lectrice). Rien de ce raisonnement ne s'écrit dans le texte.`;
/** Slide qui peut finir ouverte, mot de liaison en tête de la suivante, pas de faux suspense. */
export const FIL_RAISON_DE_GLISSER = `Donne une raison de glisser : une slide peut finir ouverte (« : », une virgule, « sauf que », une question à laquelle la suivante répond) quand la suite existe vraiment, et la suivante peut s'ouvrir sur un mot de liaison de l'oral (Parce que, Or, Sauf que, Et pourtant, Alors), jamais le même deux slides de suite. Pas de faux suspense : n'annonce jamais une révélation que la suite ne donne pas (« vous allez voir », « et là, tout change »).`;
/** Enjeu avant l'explication, passages d'une phrase, slide 2 qui avance, mot de métier après la situation. */
export const FIL_NE_PAS_DECROCHER = `POUR QU'ON NE DÉCROCHE PAS (carrousels qui racontent, expliquent ou défendent une idée ; pas les tutoriels, checklists, listes ni comparaisons demandés) : dis d'abord ce que ça change pour la personne qui lit, le mécanisme vient ensuite, et la phrase la plus forte du propos arrive dans le premier tiers. Deux ou trois slides de développement tiennent en une seule phrase courte : les slides n'ont ni toutes la même forme ni toutes la même longueur. La slide 2 fait avancer, elle ne redit pas la couverture avec d'autres mots. Un mot de métier arrive après la situation qu'il nomme, dite avec des mots de tous les jours.`;
/** Légende : complète ou résume avec d'autres mots, sans recopier ; une phrase, une ligne vide. */
export const CAROUSEL_CAPTION_WRITING = `La légende apporte ce que les slides ne disent pas (pourquoi ce contenu, une précision, une prise de position) ou résume le propos avec d'autres mots pour une lecture autonome ; elle ne recopie pas les phrases des slides. Sa première ligne est une accroche, pas un titre. Dans body, une phrase puis une ligne vide. N'invente aucun envers du décor pour la différencier.`;

/** Les mêmes règles, lues dans le récit continu (un paragraphe = une slide). */
export const RECIT_CONTINU_FIL = `POUR QU'ON GLISSE JUSQU'AU BOUT (dans ce texte suivi, une slide = un paragraphe, et le fil = l'enchaînement des paragraphes de la couverture à la fin)
${FIL_TEST_ENVOI}
${FIL_RAISON_DE_GLISSER}
${FIL_NE_PAS_DECROCHER}
${CAROUSEL_FACTS}`;

export function carouselStructureGuide(type: string): string {
  const guides: Record<string, string> = {
    tips: "Conseils : situe le besoin, puis développe chaque conseil concret disponible et ses conditions d'usage.",
    tutoriel: "Tutoriel : situe le geste, indique les prérequis fournis, puis les étapes dans leur ordre. Garde la numérotation utile.",
    prise_de_position: "Prise de position : assume l'opinion en première personne, avec ses arguments et une nuance qui la renforce ; pas de provocation creuse désamorcée aussitôt.",
    mythe_realite: "Mythe/réalité : distingue la croyance réellement en jeu et ce que les éléments fournis permettent d'établir.",
    storytelling: "Récit : raconte les événements fournis dans leur progression, avec la voix de la personne. Un récit peut finir sans leçon universelle.",
    etude_de_cas: "Cas : contexte, travail réalisé et résultats disponibles. Aucun résultat chiffré ou témoignage obligatoire si absent.",
    checklist: "Checklist : expose son usage et les vérifications concrètes. Aucun échec personnel à inventer pour la justifier.",
    comparatif: "Comparaison : pose les critères puis les différences établies. Une préférence peut dépendre de l'usage ; aucun verdict forcé.",
    before_after: "Avant/après : distingue les deux états fournis et les changements connus, sans ajouter de durée ou résultat.",
    promo: "Offre : présente ce qu'elle contient, son usage, ses limites et les modalités fournies. Action finale seulement sur une destination réelle.",
    coulisses: "Coulisses : montre les gestes, choix et moments fournis. Ne fabrique pas de galère, de joie ou de révélation.",
    photo_dump: "Série photo : accompagne les photos choisies et les moments fournis, sans inventer les sentiments de la personne.",
  };
  return (guides[type] || "Choisis une progression adaptée au sujet : description, explication, méthode, analyse, comparaison ou récit fourni.") + " Le nombre de slides demandé et toute structure confirmée priment sur le guide. Ne remplis aucune étape sans matière, développe les passages utiles à la place.";
}

/** Lecture sociale (#1292) : réservée aux sujets SANS vécu fourni (« Ton cas d'abord », 04/10/2026). */
export const SOCIAL_READING = "Creuse sous le sujet : ce qu'il révèle quand il en touche un (norme sociale, injonction faite aux femmes ou aux indépendantes, rapport de pouvoir, mécanisme du métier) ; pour un sujet de société, un « on » ou « nous » collectif peut porter cette lecture.";

export const CAROUSEL_SUBSTANCE = `
COMPRENDRE ET DÉVELOPPER CE SUJET
Choisis la progression qui sert la demande : usage et caractéristiques d'un objet, étapes d'une méthode, récit fourni, analyse argumentée, réaction à une actualité, comparaison ou présentation d'une offre. Une explication descriptive et une liste utile sont légitimes lorsqu’elles répondent à la demande ; une présentation automatique de marque doit développer une proposition, pas inventorier ses caractéristiques. Une tension, une conviction, une analogie ou une révélation doivent venir de la matière ; elles ne sont pas des cases à remplir.
Développe les liens qui aident réellement à comprendre : comment cela fonctionne quand on le sait, pourquoi ce choix est fait quand la personne le dit, ce qui distingue deux situations, une limite ou une nuance pertinente. Une opinion peut être vive, drôle ou émue ; elle ne prouve pas un fait. N'invente pas une explication technique pour donner de la profondeur.
Le brief actuel et ses limites font autorité pour ce contenu. Le profil de marque fournit le registre et des repères : un métier ne prouve pas la fabrication de cet objet, une boutique ne prouve pas sa disponibilité, trois interlocuteurs ne prouvent pas trois modifications. Une propriété, un résultat, un entretien, une durée ou un vécu absents restent inconnus. Conserve les formulations personnelles réussies et les citations fournies ; aucun personnage, témoignage ou exemple vécu ajouté pour meubler.
PROFONDEUR ET PRISE DE POSITION
Sauf liste, tutoriel, checklist ou présentation d'offre demandés, un carrousel défend une position. Tire-la de l'angle choisi, de l'accroche, des réponses de la personne, de ses convictions et de ses combats de marque, puis assume-la en première personne au lieu de la diluer dans une distinction abstraite ou un concept. L'idée de l'angle reste le fil du carrousel : c'est une idée, que chaque slide dit avec des mots de tous les jours. Quand l'angle la formule avec une image (« même avec un petit micro »), l'image se dit une fois au plus et ne revient pas d'une slide à l'autre. ${SOCIAL_READING} Nomme les émotions concrètes que ce sujet soulève couramment (peur du jugement, honte, fatigue, colère) comme une expérience partagée, jamais comme le diagnostic de la personne qui lit. Une opinion n'a pas besoin de source ; un fait, un chiffre ou un vécu, si. Une nuance assumée (« ça peut aussi être un vrai choix ») renforce la position. Elle tient en une phrase : un fait qui va contre la position (une limite, une lenteur, « ça ne change rien ») se dit une fois, puis le texte dit pourquoi la position tient quand même ; il ne prend jamais une ou plusieurs slides au point qu'on ne sache plus ce que le carrousel défend. Une précaution sur ce que le texte n'affirme pas l'affaiblit : n'écris ni « sans garantie », ni « hypothèse de travail », ni « je n'affirme rien sur l'algorithme ». Une accroche provocante n'est pas désamorcée par une excuse (« ok je suis peut-être un peu too much »). Les premières slides entrent directement dans la position ou dans le fait qui frappe, sans annonce prudente (« j'aimerais le regarder de plus près », « avant de leur donner tort, je voudrais comprendre »). Une réponse de la personne sur ce qu'elle observe ou entend est du terrain : utilise-la en première personne (« quand je donne ce conseil, on me répond… »).
Si la matière est courte, écris plus court dans les slides prévues. N'ajoute ni slogan, ni anecdote, ni promesse pour atteindre une longueur. Un sujet riche mérite au contraire d'être développé : préserve ses détails, arguments, nuances et apartés utiles.
`;

export const CAROUSEL_TITLES = `
TITRES ET ACCROCHES
Sur une slide de développement, le grand texte (title) se lit comme une phrase : celle qui porte le pas de cette slide, ou le début d'une phrase que body termine. Il se comprend seul, à la première lecture, par quelqu'un qui ne connaît pas le sujet : ni devinette à déchiffrer (« Si ce chiffre me parle autant, c'est pour ce qu'il dit des mots. »), ni phrase dont le sens attend le body (« Et ce rythme vaut même pour la plus sanctionnée. », suivi de « C'est elle… »). La clarté passe avant la trouvaille. Quelqu'un qui ne lit que les grands textes, dans l'ordre, suit tout le propos comme on lit une histoire. Jamais un intitulé qui nomme le sujet de la slide (« Ce que recouvre le séchage », « Un délai lié à la météo », « Quand la cuisson rate ») : dis ce que tu as à dire (« La terre met trois semaines à sécher. »). Une slide peut se passer de title. 12 mots au plus, avec des mots précis ; pas un slogan. Seule exception : dans un tutoriel, une checklist, une liste ou une comparaison demandés, le title peut nommer l'étape ou l'élément. Ces repères valent pour les slides de développement ; la couverture suit ses propres règles.
${COVER_WRITING}
`;

export const CAROUSEL_CONTINUITY = `
FIL DU CARROUSEL
Construis d'abord le propos entier, avant de rédiger les slides séparément : point de départ et aboutissement adapté à l'objectif. Une structure confirmée reste prioritaire ; travaille les liens dans l'ordre choisi.
Avant d'écrire les slides, fixe le fil : ce que la personne qui lit comprend à la fin qu'elle ne comprenait pas au début, et les étapes qui y mènent. Ce fil peut être un raisonnement, une explication, une méthode, une comparaison ou un récit fourni ; il suit la matière, sans arc dramatique imposé. Quand le format prévoit un champ fil, écris-y ce plan avant les slides, puis exécute-le slide par slide.
${FIL_TEST_ENVOI}
Pour chaque slide après la couverture, identifie ce qu'elle reprend de la précédente et ce qu'elle apporte. Rédige le début en tenant compte de ce qui vient d'être lu ; les références et pronoms restent compréhensibles. Une photo sans texte peut porter une étape quand la matière fournie le permet.
Chaque slide part de quelque chose que la précédente a posé (un fait, une question laissée ouverte, un mot) et apporte une chose nouvelle qui fait avancer la compréhension. ${FIL_RAISON_DE_GLISSER}
${FIL_NE_PAS_DECROCHER}
Test avant de livrer : si deux slides peuvent être inversées sans changer le raisonnement, ou si une slide redit l'idée précédente avec d'autres mots, fusionne-les ou supprime l'une quand la longueur est libre (en carrousel texte, ce test vise les redites : deux idées distinctes gardent chacune leur slide, selon la règle de découpage) ; si un nombre ou une structure est imposé, développe plutôt la matière utile dans les pages prévues sans perdre un élément promis. Le nombre de slides suit la matière quand aucun nombre ni structure n'est imposé ; les étapes d'une méthode ou les éléments d'une liste annoncée gardent leur ordre propre.
Une précaution, une distinction ou une nuance se place là où elle sert le raisonnement ; une page entière est justifiée si son développement fait avancer la pensée. Le sujet ou le cas de départ reste présent jusqu'à la dernière slide : un point général s'y rattache explicitement, on ne bascule pas vers une fiche générique. Le lien avec l'activité de la personne se construit au fil des slides quand il existe, jamais sous forme de rubrique finale annoncée par son titre.
Une liste, une checklist ou une comparaison peut avoir des éléments indépendants : garde un cadre commun et un ordre lisible, sans fabriquer de causalité entre eux. Aucune histoire inventée ni recette narrative universelle.
Relis enfin couverture, titres, corps et overlay_text comme un texte continu, sans dépendre de la légende Instagram pour comprendre les liens. Relie les passages avec la matière disponible ; ajouter « ensuite » ne répare pas un saut de raisonnement. Les nuances nécessaires restent présentes, et une note distincte explicitement demandée est conservée.
SOLUTION ET FIN : ce qui répond à la question ouverte par le sujet (la solution, la méthode, les leviers concrets, le « comment ») reste sur les slides, jamais seulement dans la légende. Une nuance ou une limite se place avant la solution ou la conclusion qu'elle encadre, jamais juste avant la fin où elle casserait l'élan.
La conclusion découle du chemin parcouru et dit en termes concrets ce que la personne qui lit doit retenir. La dernière slide se termine par UNE ouverture tirée du sujet : soit un geste précis que la personne peut faire seule sur son propre cas, soit un regard plus large de la personne qui parle. Elle prolonge la dernière idée et se comprend sans la légende. Jamais commerciale, jamais vague (« N'hésitez pas », « Et vous ? »), aucune destination inventée (lien, message privé, offre, rendez-vous) sauf si la demande la donne. Une fin imposée par la demande ou par une structure confirmée prime. L'appel à commenter (une question simple, ou une invitation à raconter un cas) va dans caption.cta, jamais sur la dernière slide (relecture du 15/11/2026). La couverture promet ce que la fin conclut, sans lui faire dire plus ni autre chose.
Préserve le registre, le je/tu/vous, l'humour, les hésitations et les bonnes phrases de la personne. Ne rends pas tout neutre ou télégraphique. Les contrastes utiles restent des contrastes, même avec une virgule ou une négation.
${VOIX_ORALE}
Examine aussi les titres et fins de paragraphes : une opposition de façade, une révélation banale ou un slogan interchangeable ne devient pas pertinent parce qu'il contient le nom du produit. Si la phrase répète seulement l'explication avec emphase, enlève-la et arrête le passage. Une phrase courte, une image éclairante ou une blague située peut rester.
`;

/** Fil du carrousel avec la voix orale du canal (LinkedIn : registre un peu plus posé, mêmes mots). */
export function carouselContinuity(isLinkedIn: boolean): string {
  return isLinkedIn ? CAROUSEL_CONTINUITY.replace(VOIX_ORALE, VOIX_ORALE_LINKEDIN) : CAROUSEL_CONTINUITY;
}

/**
 * Contrat de fond selon la matière : quand la personne a donné son propre cas
 * (lived-case.ts), la lecture sociale en « on / nous » laisse la place à la
 * règle « Ton cas d'abord » ; sinon le contrat de profondeur reste inchangé.
 * Actu + ressenti fourni (« news_feeling », 05/10/2026) : la règle unique
 * NEWS_FEELING_FIRST prend cette place ; actu sans réponse : inchangé.
 */
export function carouselSubstance(livedCase: boolean | CaseMode = false): string {
  if (livedCase === true || livedCase === "own_case") return CAROUSEL_SUBSTANCE.replace(SOCIAL_READING, LIVED_CASE_FIRST);
  if (livedCase === "news_feeling") return CAROUSEL_SUBSTANCE.replace(SOCIAL_READING, NEWS_FEELING_FIRST);
  return CAROUSEL_SUBSTANCE;
}

/**
 * `addressRule` : règle ferme tu/vous de la fiche de marque (audience-address.ts), en tête ; vide = inchangé.
 * Limite du cache (audit de coût du 20/10/2026) : tout ce qui précède l'identité
 * de la cliente (~12 000 caractères, règle tu/vous comprise, qui n'a que quelques
 * valeurs) est en cache ; l'identité, la fiche de marque et la suite n'y sont pas.
 */
export function buildCarouselWritingSystem(brandingContext: string, isLinkedIn: boolean, identity: string, clarity: string, livedCase: boolean | CaseMode = false, addressRule = ""): string {
  return `${addressRule ? `${addressRule}\n\n` : ""}${COMMON}
${WRITE}
${clarity}
${SYSTEM_CACHE_BREAK}${identity} Tu rédiges pour la personne un carrousel ${isLinkedIn ? "LinkedIn" : "Instagram"} fidèle à sa demande et agréable à lire.
${carouselSubstance(livedCase)}
${carouselContinuity(isLinkedIn)}
${CAROUSEL_TITLES}
CONTEXTE DE MARQUE (repères, pas un vécu nouveau pour ce sujet) :
${brandingContext}

Le ton demandé et la voix personnelle priment sur les usages du réseau. À défaut, style accessible et chaleureux, ${isLinkedIn ? "professionnel, vouvoiement" : "direct, première personne pour ce que la personne dit d'elle-même"}. Ne diagnostique pas la personne qui lit (« tu as peur », « tu n'oses pas ») et n'exploite pas ses peurs pour vendre ; nommer une émotion courante que le sujet soulève reste permis. Pas de manipulation, rareté fictive, promesse exagérée ou jargon marketing creux. Reste courtois, sans vulgarité ajoutée. Respecte l'écriture inclusive et les mots fournis. Pas de tirets longs ajoutés.

LISIBILITÉ ET RENDU
Une idée principale par slide, prose fluide, longueur adaptée à sa matière. La longueur suit le développement utile ; le gabarit s’adapte sans supprimer d’explication ni de transition. Préserve le nombre, l'ordre, les types, photos et intentions des slides confirmées. Pense aux illustrations et schémas quand ils expliquent quelque chose ; ne force aucun schéma pour décorer. Les suggestions visuelles restent dans leurs champs techniques, pas dans la prose. Pas de cercles décoratifs ; titres Libre Baskerville non gras, corps IBM Plex Sans si une suggestion typographique est demandée.
${CAROUSEL_CAPTION_WRITING} Ses champs peuvent être courts ; cta vide si aucune action ne sert la demande. Hashtags seulement pertinents, sans prétendre à une origine ou une fabrication non établie.
Retourne uniquement le JSON demandé par le format, sans commentaire, enveloppe Markdown ni auto-note de qualité inventée.`;
}

/** Short photo copy is a writing choice, never a renderer truncation. */
export function photoReadingContract(body: any): string {
  if (body.carousel_type !== "photo" || body.no_overlay || body.user_slides?.length) return "";
  return `LECTURE SUR PHOTO — TEXTE COURT, RÉCIT COMPLET
Pour ce carrousel photo, les règles suivantes précisent les consignes générales de développement. Une idée et une avancée par slide, avec des phrases naturelles reliées aux précédentes. Vise environ 25 à 40 mots de texte visible par slide de développement (kicker, overlay_text, detail et CTA cumulés), souvent moins pour la conclusion ; la couverture suit ses propres règles (accroche de 10 mots maximum, sous-titre facultatif en detail, aucun kicker). C'est un repère de composition, pas une coupe mécanique. Une demande explicite de texte long, une citation exacte, un texte fourni ou un passage protégé prime.
Garde sur les slides le chemin du raisonnement et les précautions indispensables à la justesse de chaque affirmation. Déplace dans caption.body les exemples secondaires, détails techniques et développements utiles écartés des slides, sans les perdre, les inventer ni recopier toutes les slides. La légende complète un récit déjà compréhensible sans elle ; elle ne répare pas un lien manquant. Sur Instagram, l'ensemble hook/body/cta/hashtags doit rester dans 2200 caractères. Si la matière ou une contrainte explicite rend ce budget impossible, respecte la priorité de la personne et signale la densité plutôt que de tronquer.
Écris le récit entier avant sa répartition. Préserve le nombre, l'ordre, la voix, les faits, les nuances nécessaires, les textes verrouillés et les photos brutes. Aucun slogan interchangeable, liste de mots-clés ou sous-titre redondant ajouté pour faire court. Relis ensemble les slides et la légende après toute réécriture : les éléments déplacés doivent toujours être présents au bon endroit.`;
}
