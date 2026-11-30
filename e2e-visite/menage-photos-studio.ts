/**
 * Ménage des tests qui passent par « Mes photos » puis le Studio (30/11/2026).
 *
 * Deux traces possibles sur le compte test :
 *   - une PHOTO (photo d'essai envoyée, fond blanc rangé tout seul) ;
 *   - une SESSION Studio : « Modifier la photo » en ouvre une sur la photo.
 *
 * Le ménage d'avant vivait dans la page (survol de la carte, clic « Retirer ») :
 * le 30/11/2026 la photo d'essai « fixtures-cover-test » est restée dans la
 * bibliothèque sans que rien ne le dise. Ici :
 *   1. on note les identifiants que le test a créés (jamais une recherche par
 *      titre, sauf la photo d'essai dont le nom n'existe que dans les tests) ;
 *   2. on les retire par les mêmes appels que les boutons de l'app (une photo
 *      se retire de la bibliothèque, une session s'archive : l'app n'offre pas
 *      de suppression) ;
 *   3. on RECOMPTE, et s'il reste une trace le test ÉCHOUE avec les
 *      identifiants à retirer.
 */
import { expect, type Locator, type Page } from "@playwright/test";
import { configSupabase, tokenCamille } from "./nettoyage-camille";

/** Le nom du fichier d'essai envoyé par les tests (fixtures-cover-test.jpg). */
export const NOM_PHOTO_ESSAI = "cover-test";

export type EtatCompte = {
  /** Photos visibles dans « Mes photos ». */
  photos: number;
  /** Dont photos d'essai restées d'un passage précédent. */
  photosEssai: number;
  /** Sessions Studio ouvertes (non archivées). */
  sessions: number;
};

async function entetes(): Promise<{ url: string; h: Record<string, string> }> {
  const { url, anon } = configSupabase();
  let token: string | null = null;
  for (let i = 0; i < 3 && !token; i++) token = await tokenCamille().catch(() => null);
  if (!url || !anon || !token) throw new Error("ménage photos/Studio : connexion au compte test impossible (config ou jeton absent)");
  return { url, h: { apikey: anon, Authorization: `Bearer ${token}`, "content-type": "application/json" } };
}

async function compte(url: string, h: Record<string, string>, requete: string): Promise<number> {
  const res = await fetch(`${url}/rest/v1/${requete}`, {
    headers: { ...h, Prefer: "count=exact", Range: "0-0" },
    signal: AbortSignal.timeout(20_000),
  });
  const total = Number((res.headers.get("content-range") || "").split("/")[1]);
  if (!res.ok || !Number.isFinite(total)) throw new Error(`ménage photos/Studio : comptage impossible (${requete.split("?")[0]} ${res.status})`);
  return total;
}

/** Ce que le compte test contient, lu en base (indépendant de la page). */
export async function etatCompte(): Promise<EtatCompte> {
  const { url, h } = await entetes();
  const visibles = "user_photos?select=id&removed_from_library_at=is.null";
  return {
    photos: await compte(url, h, visibles),
    photosEssai: await compte(url, h, `${visibles}&name=ilike.*${NOM_PHOTO_ESSAI}*`),
    sessions: await compte(url, h, "visual_studio_sessions?select=id&archived_at=is.null"),
  };
}

export type SuiviStudio = {
  /** Photos créées pendant le test (envoi ou rangement automatique). */
  photos: { id: string; name: string | null }[];
  /** Sessions Studio créées pendant le test. */
  sessions: { id: string; workspace_id: string }[];
  /** Attend les réponses encore en lecture. */
  pret(): Promise<void>;
};

/** À brancher AVANT toute navigation : note ce que le test crée. */
export function suiviStudio(page: Page): SuiviStudio {
  const photos: SuiviStudio["photos"] = [];
  const sessions: SuiviStudio["sessions"] = [];
  const enCours: Promise<unknown>[] = [];
  // L'identifiant d'une session est choisi par la page et part dans la DEMANDE :
  // on le note là, pas dans la réponse. Le 30/11/2026 un essai dont la réponse
  // s'est perdue a laissé une session ouverte que le ménage ne connaissait pas.
  page.on("request", (req) => {
    if (req.method() !== "POST" || !/\/functions\/v1\/visual-studio(\?|$)/.test(req.url())) return;
    try {
      const envoye = JSON.parse(req.postData() || "null") as { action?: string; workspace_id?: string; session_id?: string } | null;
      if (envoye?.action === "create" && envoye.workspace_id && envoye.session_id && !sessions.some((s) => s.id === envoye.session_id)) {
        sessions.push({ id: envoye.session_id, workspace_id: envoye.workspace_id });
      }
    } catch { /* corps illisible */ }
  });
  page.on("response", (r) => {
    const req = r.request();
    if (req.method() !== "POST" || r.status() < 200 || r.status() >= 300) return;
    if (/\/rest\/v1\/user_photos(\?|$)/.test(r.url())) {
      enCours.push(
        r.json().then((corps) => {
          for (const ligne of Array.isArray(corps) ? corps : [corps]) {
            if (typeof ligne?.id === "string") photos.push({ id: ligne.id, name: ligne.name ?? null });
          }
        }).catch(() => {}),
      );
    }
  });
  return { photos, sessions, pret: async () => { await Promise.allSettled(enCours); } };
}

/**
 * Retire ce que le test a créé, recompte, et JETTE s'il reste une trace.
 * `avant` = l'état lu au tout début du test.
 */
export async function menagePhotosStudio(suivi: SuiviStudio, avant: EtatCompte): Promise<string> {
  await suivi.pret();
  const { url, h } = await entetes();
  const soucis: string[] = [];

  // Photos : celles du test + les photos d'essai restées d'un autre passage.
  const ids = new Set(suivi.photos.map((p) => p.id));
  const restes = await fetch(
    `${url}/rest/v1/user_photos?select=id&removed_from_library_at=is.null&name=ilike.*${NOM_PHOTO_ESSAI}*`,
    { headers: h, signal: AbortSignal.timeout(20_000) },
  ).then((r) => (r.ok ? r.json() : [])).catch(() => []);
  for (const ligne of restes as { id: string }[]) ids.add(ligne.id);
  for (const id of ids) {
    const res = await fetch(`${url}/rest/v1/rpc/set_photo_library_visibility`, {
      method: "POST", headers: h, body: JSON.stringify({ p_photo_id: id, p_removed: true }),
      signal: AbortSignal.timeout(20_000),
    }).catch((e) => ({ ok: false, status: String(e) }) as const);
    if (!res.ok) soucis.push(`photo ${id} non retirée (${res.status})`);
  }

  // Sessions Studio : archivées (même appel que le bouton « Archiver »).
  for (const s of suivi.sessions) {
    try {
      const lignes = await fetch(`${url}/rest/v1/visual_studio_sessions?select=revision,archived_at&id=eq.${s.id}`, {
        headers: h, signal: AbortSignal.timeout(20_000),
      }).then((r) => r.json());
      const ligne = (lignes as { revision: number; archived_at: string | null }[])[0];
      if (!ligne || ligne.archived_at) continue;
      const res = await fetch(`${url}/functions/v1/visual-studio`, {
        method: "POST", headers: h, signal: AbortSignal.timeout(60_000),
        body: JSON.stringify({ action: "archive", workspace_id: s.workspace_id, session_id: s.id, revision: ligne.revision, studio_version: 4 }),
      });
      if (!res.ok) soucis.push(`session Studio ${s.id} non archivée (${res.status})`);
    } catch (e) {
      soucis.push(`session Studio ${s.id} non archivée (${e instanceof Error ? e.message : e})`);
    }
  }

  const apres = await etatCompte();
  const attendues = avant.photos - avant.photosEssai;
  if (apres.photos !== attendues) soucis.push(`« Mes photos » : ${apres.photos} photo(s) au lieu de ${attendues}`);
  if (apres.photosEssai !== 0) soucis.push(`${apres.photosEssai} photo(s) d'essai « ${NOM_PHOTO_ESSAI} » encore visibles`);
  if (apres.sessions !== avant.sessions) soucis.push(`sessions Studio ouvertes : ${apres.sessions} au lieu de ${avant.sessions}`);

  const bilan = `photos ${avant.photos} → ${apres.photos} (${ids.size} retirée(s), dont ${avant.photosEssai} reste(s) d'un autre passage), sessions Studio ouvertes ${avant.sessions} → ${apres.sessions} (${suivi.sessions.length} archivée(s))`;
  if (soucis.length) {
    throw new Error(
      `🧹 ménage photos/Studio KO : ${soucis.join(" ; ")}. ${bilan}. Créé par ce test : photos [${suivi.photos.map((p) => p.id).join(", ")}], sessions [${suivi.sessions.map((s) => s.id).join(", ")}]`,
    );
  }
  return `🧹 ménage photos/Studio OK : ${bilan}`;
}

/**
 * De la fiche d'une photo de « Mes photos » jusqu'à un outil du Studio.
 *
 * Depuis le 27/11/2026 la fiche n'a plus qu'une porte, « Modifier la photo »,
 * qui ouvre le Studio sur cette photo ; le fond blanc et le changement de décor
 * sont rangés dans son menu « Plus d'outils » (mêmes fenêtres qu'avant).
 * `carte` = le bouton « Ouvrir <nom> » de la photo dans la grille.
 */
export async function ouvreOutilStudio(page: Page, carte: Locator, outil: RegExp): Promise<void> {
  await carte.click();
  await page.getByRole("button", { name: "Modifier la photo" }).click();
  await page.waitForURL(/\/photos\/studio/, { timeout: 15_000 });
  // Le menu reste grisé tant que la session s'ouvre sur la photo.
  const menu = page.getByRole("button", { name: /Plus d.outils/ });
  await expect(menu).toBeEnabled({ timeout: 60_000 });
  await menu.click();
  await page.getByRole("menuitem", { name: outil }).click();
}

/** Retour à « Mes photos » par le lien du Studio : jamais un rechargement. */
export async function retourBibliotheque(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Bibliothèque", exact: true }).click();
  await page.waitForURL((u) => u.pathname === "/photos", { timeout: 15_000 });
}

/** Pose un témoin qui disparaît à tout rechargement de la page. */
export async function poseTemoinSansRechargement(page: Page): Promise<void> {
  await page.evaluate(() => { (window as unknown as { __visiteSansRechargement?: boolean }).__visiteSansRechargement = true; });
}

export async function temoinToujoursLa(page: Page): Promise<boolean> {
  return page.evaluate(() => (window as unknown as { __visiteSansRechargement?: boolean }).__visiteSansRechargement === true);
}
