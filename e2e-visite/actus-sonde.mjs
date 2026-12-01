/**
 * SONDE DU LUNDI — « Réagir à une actualité » (29/11/2026, accord de Laetitia).
 *
 * Pourquoi elle existe : le 28/11/2026, l'écran proposait 6 « actus » dont une
 * seule de la semaine, puis 4 actus sur le même mouvement social. Aucune
 * routine ne regardait cet écran. La sonde lance UNE recherche sur le compte
 * de référence (« Camille »), par appel direct à la fonction : rien n'est rangé
 * dans « Mes idées », aucune trace à retirer.
 *
 * Coût : une recherche d'actus par lancement → LUNDI SEULEMENT, jamais dans la
 * visite du matin.
 *
 * Une ligne au rapport :
 *   📰 Actus : 3 proposées (3 grand public, 0 secteur), 3 sujets, 3 familles,
 *   la plus vieille a 9 j, 0 lien d'archives, 1re à 16 s, liste à 28 s → ✅
 *
 * 🟠 dès qu'un seuil est franchi (écrits dans SEUILS, repris dans la consigne
 * du bilan) : moins de 4 actus (la liste vise 5 depuis le 29/11/2026), une actu de plus de 21 jours, deux actus sur le
 * même sujet, moins de 2 familles, aucune actu de secteur (depuis le 01/12/2026),
 * liste en plus de 60 s, ou erreur.
 *
 * Usage :
 *   node e2e-visite/actus-sonde.mjs                 → recherche réelle
 *   node e2e-visite/actus-sonde.mjs --depuis f.json → relit une réponse gardée
 *     ({ actus: [...] }), sans appel : sert à vérifier que la sonde passe au 🟠
 *     sur un ancien défaut.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

export const SEUILS = { actusMin: 4, joursMax: 21, famillesMin: 2, listeMaxS: 60, secteurMin: 1 };

const cle = (v) => typeof v === "string" ? v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() : "";
const archives = (url) => { try { return /\/archives?[a-z-]*(\/|$)/i.test(new URL(url).pathname); } catch { return false; } };

/** Lit une liste d'actus et rend la ligne du rapport + les alertes. */
export function lireActus(actus, { premiereS = null, listeS = null, maintenant = Date.now(), erreur = null } = {}) {
  const liste = Array.isArray(actus) ? actus : [];
  const ages = liste.map((a) => /^\d{4}-\d{2}-\d{2}/.test(a?.date_publication || "") ? Math.round((maintenant - new Date(`${a.date_publication.slice(0, 10)}T12:00:00Z`).getTime()) / 86_400_000) : null).filter((n) => n !== null);
  const sujets = liste.map((a) => cle(a?.evenement));
  const sujetsNommes = sujets.filter(Boolean);
  const familles = [...new Set(liste.map((a) => a?.famille).filter(Boolean))];
  const globales = liste.filter((a) => a?.type !== "niche").length;
  const plusVieille = ages.length ? Math.max(...ages) : null;
  const nbArchives = liste.filter((a) => archives(a?.source_url)).length;

  const alertes = [];
  if (erreur) alertes.push(`erreur : ${erreur}`);
  if (liste.length < SEUILS.actusMin) alertes.push(`${liste.length} actu(s), il en faut ${SEUILS.actusMin}`);
  if (plusVieille !== null && plusVieille > SEUILS.joursMax) alertes.push(`une actu a ${plusVieille} jours (max ${SEUILS.joursMax})`);
  if (liste.length > 0 && sujetsNommes.length < liste.length) alertes.push(`${liste.length - sujetsNommes.length} actu(s) sans sujet nommé`);
  if (new Set(sujetsNommes).size < sujetsNommes.length) alertes.push("deux actus sur le même sujet");
  if (liste.length >= SEUILS.actusMin && familles.length < SEUILS.famillesMin) alertes.push(`${familles.length} famille(s), il en faut ${SEUILS.famillesMin}`);
  // 30/11/2026 : « Mon secteur » restait à 0 sur le compte de Laetitia sans que
  // la sonde le dise (elle comptait le secteur mais le lisait comme normal).
  // Depuis #2247, la fonction garantit au moins une actu du métier.
  if (liste.length > 0 && liste.length - globales < SEUILS.secteurMin) alertes.push(`${liste.length - globales} actu de secteur, il en faut ${SEUILS.secteurMin}`);
  if (listeS !== null && listeS > SEUILS.listeMaxS) alertes.push(`liste en ${listeS} s (max ${SEUILS.listeMaxS})`);

  const temps = listeS === null ? "" : `, ${premiereS === null ? "aucune actu en cours de route" : `1re à ${premiereS} s`}, liste à ${listeS} s`;
  const ligne = `📰 Actus : ${liste.length} proposées (${globales} grand public, ${liste.length - globales} secteur), ${new Set(sujetsNommes).size} sujets, ${familles.length} familles${familles.length ? ` (${familles.sort().join(", ")})` : ""}, la plus vieille a ${plusVieille ?? "?"} j, ${nbArchives} lien(s) d'archives${temps} → ${alertes.length ? `🟠 ${alertes.join(" ; ")}` : "✅"}`;
  return { ligne, alertes };
}

function readEnvFile(file) {
  const vars = {};
  if (!fs.existsSync(file)) return vars;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return vars;
}

async function rechercher() {
  const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
  const env = { ...readEnvFile(path.join(REPO, ".env")), ...readEnvFile(path.join(REPO, ".env.visite.local")) };
  const URL_SB = process.env.VITE_SUPABASE_URL || env.VITE_SUPABASE_URL;
  const ANON = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const EMAIL = process.env.VISITE_EMAIL || env.VISITE_EMAIL || "laetitiatest@nowadaysagency.com";
  const PWD = process.env.VISITE_PASSWORD || env.VISITE_PASSWORD;
  // Espace du compte de référence : sans lui, la fonction ne lit pas la fiche de marque.
  const ESPACE = process.env.VISITE_WORKSPACE_ID || env.VISITE_WORKSPACE_ID || "80feeb28-932d-4091-9ade-f6235bdc11bc";
  if (!URL_SB || !ANON || !PWD) return { erreur: "config manquante (.env, .env.visite.local)" };

  const tok = await fetch(`${URL_SB}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON, "content-type": "application/json" }, body: JSON.stringify({ email: EMAIL, password: PWD }) });
  if (!tok.ok) return { erreur: `connexion refusée (HTTP ${tok.status})` };
  const { access_token } = await tok.json();

  const t0 = Date.now();
  const secondes = () => Math.round((Date.now() - t0) / 100) / 10;
  const res = await fetch(`${URL_SB}/functions/v1/newsjacking-ai`, {
    method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${access_token}`, "content-type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify({ workspace_id: ESPACE, excluded_urls: [] }),
    signal: AbortSignal.timeout(150_000),
  });
  if (!res.ok || !res.body) return { erreur: `HTTP ${res.status}`, listeS: secondes() };

  let premiereS = null, fin = null, tampon = "";
  const dec = new TextDecoder();
  for await (const morceau of res.body) {
    tampon += dec.decode(morceau, { stream: true });
    let i;
    while ((i = tampon.indexOf("\n\n")) >= 0) {
      const data = (tampon.slice(0, i).match(/^data: ?(.*)$/m) || [])[1];
      tampon = tampon.slice(i + 2);
      if (!data) continue;
      let d; try { d = JSON.parse(data); } catch { continue; }
      if (d?.actu && premiereS === null) premiereS = secondes();
      if (d?.type === "done") fin = typeof d.full === "string" ? JSON.parse(d.full) : d.full;
      if (d?.type === "error") return { erreur: String(d.error || d.message || "erreur du flux").slice(0, 120), listeS: secondes() };
    }
  }
  if (!fin) return { erreur: "flux fini sans réponse", listeS: secondes() };
  return { actus: fin.actus || [], premiereS, listeS: secondes(), erreur: fin.error || null };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const iDepuis = process.argv.indexOf("--depuis");
  let r;
  try {
    r = iDepuis > 0 ? { actus: JSON.parse(fs.readFileSync(process.argv[iDepuis + 1], "utf8")).actus } : await rechercher();
  } catch (e) {
    r = { erreur: String(e?.message || e).slice(0, 120) };
  }
  const { ligne, alertes } = lireActus(r.actus, r);
  console.log(ligne);
  for (const a of r.actus || []) console.log(`   · [${a.famille || "?"}] ${a.titre} — ${a.source || "?"} (${a.date_publication || "sans date"})`);
  process.exit(alertes.length ? 2 : 0);
}
