// Actus vérifiables (18/10/2026) : une actu n'est renvoyée que si son lien est
// une page réellement trouvée par la recherche (web search de Claude ou
// Perplexity). Même règle que les faits du web des carrousels (#1723) : sans
// page trouvée, pas d'actu. Mesuré le 17/10 : 0 lien sur 6 actus, des chiffres
// sans source, des blogs de marque cités comme source.
//
// Contient aussi la normalisation des champs (sortie de index.ts, gelé par le
// cliquet anti-dette).

export interface PageTrouvee {
  url: string;
  date?: string; // AAAA-MM-JJ
}

const ALLOWED_AXES = new Set(["mot_qui_revient", "obsession_collective", "comportement_emergent", "debat_recurrent", "objet_culturel", "actu_connectable"]);
const ALLOWED_TONS = new Set(["confortable", "entre_deux", "decalant"]);
const ALLOWED_PONTS = new Set(["fort", "moyen", "fragile"]);
const ALLOWED_TYPES = new Set(["globale", "niche"]);
const ALLOWED_FAMILLES = new Set(["societe", "culture", "quotidien", "medias_people", "sciences_planete", "sport"]);

/** Clé de comparaison d'une adresse : hôte sans www, chemin sans / final, sans paramètres. */
export function cleUrl(url: unknown): string | null {
  if (typeof url !== "string" || !url.trim()) return null;
  try {
    const u = new URL(url.trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const chemin = decodeURIComponent(u.pathname).replace(/\/+$/, "");
    return `${host}${chemin}`;
  } catch {
    return null;
  }
}

/** Date lisible par la machine (AAAA-MM-JJ) depuis une date ISO, « October 14, 2026 » ou « 3 days ago ». */
export function dateIso(valeur: unknown, maintenant = Date.now()): string | undefined {
  if (typeof valeur !== "string" || !valeur.trim()) return undefined;
  const v = valeur.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const rel = /^(\d+)\s+(minute|hour|day|week|month)s?\s+ago$/i.exec(v);
  if (rel) {
    const unite = { minute: 60_000, hour: 3_600_000, day: 86_400_000, week: 7 * 86_400_000, month: 30 * 86_400_000 }[rel[2].toLowerCase() as "day"];
    return new Date(maintenant - Number(rel[1]) * unite).toISOString().slice(0, 10);
  }
  // « October 14, 2026 » est lu à minuit heure locale : on garde le jour local.
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return undefined;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Pages trouvées pendant la recherche : résultats du web search, citations, actus Perplexity. */
export function pagesTrouvees(
  contenu: any[],
  perplexity: { source_url?: string; date_publication?: string }[] = [],
): Map<string, PageTrouvee> {
  const pages = new Map<string, PageTrouvee>();
  const ajouter = (url: unknown, date?: unknown) => {
    const cle = cleUrl(url);
    if (!cle) return;
    const deja = pages.get(cle);
    pages.set(cle, { url: deja?.url ?? (url as string).trim(), date: deja?.date ?? dateIso(date) });
  };
  for (const bloc of contenu || []) {
    if (bloc?.type === "web_search_tool_result" && Array.isArray(bloc.content)) {
      for (const r of bloc.content) if (r?.type === "web_search_result") ajouter(r.url, r.page_age);
    }
    if (bloc?.type === "text" && Array.isArray(bloc.citations)) {
      for (const c of bloc.citations) ajouter(c?.url);
    }
  }
  for (const a of perplexity) ajouter(a.source_url, a.date_publication);
  return pages;
}

/** Garde seulement les actus dont le lien est une page trouvée ; ajoute la date si on la connaît. */
export function garderActusSourcees(actus: any[], pages: Map<string, PageTrouvee>): { gardees: any[]; retirees: string[] } {
  const gardees: any[] = [];
  const retirees: string[] = [];
  for (const a of actus) {
    const page = pages.get(cleUrl(a?.source_url) ?? "");
    if (!page) {
      retirees.push(String(a?.titre || "").slice(0, 80));
      continue;
    }
    const hote = new URL(page.url).hostname.replace(/^www\./, "");
    gardees.push({
      ...a,
      source_url: page.url,
      source: typeof a.source === "string" && a.source.trim() ? a.source : hote,
      date_publication: dateIso(a.date_publication) ?? page.date,
    });
  }
  return { gardees, retirees };
}

/**
 * Une actu a moins de `maxJours` (28/11/2026) : relevé sur le compte de
 * Laetitia, 5 « actus » sur 6 dataient de janvier à septembre. La consigne
 * demandait déjà du récent ; la garde est donc dans le code. Une actu sans
 * date connue est gardée (on ne peut pas la juger).
 */
export function garderActusFraiches(actus: any[], maxJours: number, maintenant = Date.now()): { gardees: any[]; retirees: string[] } {
  const gardees: any[] = [];
  const retirees: string[] = [];
  for (const a of actus) {
    const jour = dateIso(a?.date_publication, maintenant);
    const age = jour ? (maintenant - new Date(`${jour}T12:00:00Z`).getTime()) / 86_400_000 : 0;
    if (age > maxJours) retirees.push(`${String(a?.titre || "").slice(0, 60)} (${jour})`);
    else gardees.push(a);
  }
  return { gardees, retirees };
}

/** Clé de comparaison d'un évènement : minuscules, sans accents ni ponctuation. */
export const cleEvenement = (v: unknown): string =>
  typeof v === "string" ? v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() : "";

/**
 * Une seule actu par évènement de fond (29/11/2026) : relevé sur le compte de
 * Laetitia, 4 actus sur 4 parlaient du même mouvement social. Le modèle nomme
 * l'évènement de chaque actu ; la première de chaque évènement reste, dans
 * l'ordre d'écriture (donc pareil pour les actus montrées en cours de route et
 * pour la liste finale). `vus` garde les évènements déjà pris. Une actu sans
 * évènement nommé est gardée.
 */
export function unParEvenement(actus: any[], vus: Set<string> = new Set()): { gardees: any[]; retirees: string[] } {
  const gardees: any[] = [];
  const retirees: string[] = [];
  for (const a of actus) {
    const cle = cleEvenement(a?.evenement);
    if (cle && vus.has(cle)) { retirees.push(`${String(a?.titre || "").slice(0, 60)} (${cle})`); continue; }
    if (cle) vus.add(cle);
    gardees.push(a);
  }
  return { gardees, retirees };
}

/** Répartition des actus par famille, pour le journal : « societe 2, culture 1 ». */
export const famillesDe = (actus: any[]): string => {
  const n = new Map<string, number>();
  for (const a of actus) n.set(a?.famille || "?", (n.get(a?.famille || "?") || 0) + 1);
  return [...n].map(([f, c]) => `${f} ${c}`).join(", ") || "aucune";
};

/** Actus chaudes pré-sourcées remises telles quelles quand le tri n'a rien gardé : la recherche ne revient pas vide. */
export function actusDeSecours(
  chaudes: { titre?: string; resume?: string; source?: string; source_url?: string; date_publication?: string }[],
  refuser: (texte: string) => boolean,
  dejaVues: string[],
  strip: (t: string) => string,
): any[] {
  const vues = new Set(dejaVues.map((u) => u.trim().toLowerCase()));
  return chaudes
    .filter((a) => !refuser(`${a.titre || ""} ${a.resume || ""}`) && !(a.source_url && vues.has(a.source_url.trim().toLowerCase())))
    .slice(0, 5)
    .map((a) => ({
      titre: strip(a.titre || ""),
      resume: strip(a.resume || ""),
      source: a.source,
      source_url: a.source_url,
      date_publication: dateIso(a.date_publication),
      type: "globale",
      axe: "actu_connectable",
      ton: "entre_deux",
      force_pont: "moyen",
      pertinence: "Actu chaude du moment : réagis comme témoin de ton époque, avec ce que ça t'évoque et le débat que ça ouvre, sans forcer ton métier.",
      angle_mode: "reaction",
    }));
}

/**
 * Premier tri : pas de page d'évènement ni de page d'accueil, pas de webinaire /
 * replay / salon. Il dit ce qu'il retire et pourquoi (29/11/2026 : le journal
 * affichait « 5 → 3 » sans aucune raison, deux actus partaient sans trace).
 */
export function ecarterHorsActu(actus: any[], motifs: RegExp[], sansArticle: (url: unknown) => boolean): { gardees: any[]; retirees: string[] } {
  const gardees: any[] = [], retirees: string[] = [];
  for (const a of actus) {
    const motif = sansArticle(a?.source_url) ? `page ${String(a?.source_url || "").slice(0, 60)}` : motifs.find((rx) => rx.test(`${a?.titre || ""} ${a?.resume || ""} ${a?.pertinence || ""}`))?.source;
    if (motif) retirees.push(`${String(a?.titre || "").slice(0, 60)} (${motif})`);
    else gardees.push(a);
  }
  return { gardees, retirees };
}

const motsForts = (t: unknown): Set<string> => new Set(cleEvenement(t).split(" ").filter((m) => m.length >= 5));

/**
 * Complète la liste jusqu'à `cible` avec les actus chaudes pré-sourcées que le
 * modèle n'a pas reprises (29/11/2026 : il remplissait ses 5 places avec des
 * actus de secteur dont le lien était une page d'accueil ou d'évènement, le
 * tri les retirait et la liste sortait à 2 ou 3). Jamais le même lien, jamais
 * un titre qui partage 2 mots forts avec une actu déjà là (même sujet).
 */
export function completerAvecChaudes(gardees: any[], secours: any[], cible: number, sansArticle: (url: unknown) => boolean): any[] {
  const liste = [...gardees];
  const urls = new Set(liste.map((a) => String(a?.source_url || "").trim().toLowerCase()).filter(Boolean));
  const sujets = liste.map((a) => motsForts(`${a?.titre || ""} ${a?.evenement || ""}`));
  for (const s of secours) {
    if (liste.length >= cible) break;
    const url = String(s?.source_url || "").trim().toLowerCase();
    if ((url && urls.has(url)) || sansArticle(s?.source_url)) continue;
    const mots = motsForts(s?.titre);
    if (sujets.some((deja) => [...mots].filter((m) => deja.has(m)).length >= 2)) continue;
    liste.push({ ...s, evenement: String(s?.titre || "").slice(0, 80) });
    if (url) urls.add(url);
    sujets.push(mots);
  }
  return liste;
}

/** Normalisation des champs : valeurs connues seulement (sinon le badge ne s'affiche pas côté écran). */
export function normaliserActus(actus: any[], strip: (t: string) => string): any[] {
  return actus
    .filter((a: any) => a && typeof a === "object")
    .map((a: any) => ({
      ...a,
      titre: typeof a.titre === "string" ? strip(a.titre).slice(0, 140) : "Actu",
      resume: typeof a.resume === "string" ? strip(a.resume) : "",
      source: typeof a.source === "string" ? a.source : "",
      type: ALLOWED_TYPES.has(a.type) ? a.type : "globale",
      famille: ALLOWED_FAMILLES.has(a.famille) ? a.famille : undefined,
      evenement: typeof a.evenement === "string" ? strip(a.evenement).slice(0, 80) : undefined,
      axe: ALLOWED_AXES.has(a.axe) ? a.axe : "actu_connectable",
      ton: ALLOWED_TONS.has(a.ton) ? a.ton : "entre_deux",
      force_pont: ALLOWED_PONTS.has(a.force_pont) ? a.force_pont : "moyen",
      pertinence: typeof a.pertinence === "string" ? strip(a.pertinence) : "",
      // Actu grand public gardée sans pont strict (29/11/2026) : ses angles se
      // traitent en réaction, pas en retour forcé au métier (newsjacking-angles).
      ...(a.lien === "piste" && a.type !== "niche" ? { angle_mode: "reaction" } : {}),
      faits_cles: Array.isArray(a.faits_cles)
        ? a.faits_cles
            .filter((f: unknown): f is string => typeof f === "string")
            .map((f: string) => strip(f).slice(0, 200))
            .filter((f: string) => f.length > 0)
            .slice(0, 8)
        : [],
    }));
}

/**
 * Au moins `minimum` actu(s) « Mon secteur » quand la recherche dédiée au métier
 * en a trouvé (Loom du 30/11/2026 : « Tout le monde en parle » 5, « Mon secteur » 0).
 * Le modèle a d'abord sa chance (il reçoit ces actus et écrit leur pont) ; sinon
 * le code les ajoute, en remplaçant d'abord les actus « piste » de la fin, jamais
 * au-delà de 5. Pas de doublon de lien ni de sujet.
 */
export function garantirSecteur(actus: any[], secteur: { titre?: string; resume?: string; source?: string; source_url?: string; date_publication?: string }[], minimum: number, strip: (t: string) => string): any[] {
  const liste = [...actus];
  let manque = minimum - liste.filter((a) => a?.type === "niche").length;
  if (manque <= 0 || secteur.length === 0) return liste;
  const urls = new Set(liste.map((a) => String(a?.source_url || "").trim().toLowerCase()).filter(Boolean));
  const sujets = liste.map((a) => motsForts(`${a?.titre || ""} ${a?.evenement || ""}`));
  for (const s of secteur) {
    if (manque <= 0) break;
    const url = String(s?.source_url || "").trim().toLowerCase();
    const mots = motsForts(s?.titre);
    if (!url || urls.has(url) || sujets.some((deja) => [...mots].filter((m) => deja.has(m)).length >= 2)) continue;
    const actu = {
      titre: strip(s.titre || "").slice(0, 140), resume: strip(s.resume || ""), source: s.source || "", source_url: s.source_url,
      date_publication: dateIso(s.date_publication), type: "niche", famille: "quotidien", evenement: strip(s.titre || "").slice(0, 80),
      axe: "actu_connectable", ton: "entre_deux", force_pont: "fort", lien: "direct", faits_cles: [],
      pertinence: "Actu de ton métier : dis à tes clientes ce que ça change pour elles, avec ton regard de professionnelle.",
    };
    if (liste.length >= 5) {
      const i = [...liste.keys()].reverse().find((k) => liste[k]?.type !== "niche" && liste[k]?.lien === "piste") ?? [...liste.keys()].reverse().find((k) => liste[k]?.type !== "niche");
      if (i === undefined) break;
      liste[i] = actu;
    } else liste.push(actu);
    urls.add(url); sujets.push(mots); manque--;
  }
  return liste;
}

const MOTS_CULTURE = /\b(film|films|série|séries|album|roman|livre|exposition|concert|tournée|bande-annonce|cinéma|box-office|festival|acteur|actrice|réalisat\w*|chanteuse|chanteur|rappeur|James Bond)\b/i;

/**
 * Sortie culturelle sans lien direct avec le métier (Loom du 30/11/2026 : « une
 * des actus est un film sans lien avec mon métier » ; revu le même jour après la
 * correction de la consigne : « Robert Pattinson devient le prochain James Bond »
 * arrivait encore en piste de réaction par la recherche grand public). Retirée,
 * qu'elle vienne du modèle (famille « culture ») ou des actus de secours (mots).
 */
export function cultureSansLien(a: any): boolean {
  if (!a || a.lien === "direct" || a.type === "niche") return false;
  return a.famille === "culture" || (!a.famille && MOTS_CULTURE.test(`${a.titre || ""} ${a.resume || ""}`));
}
