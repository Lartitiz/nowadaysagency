/**
 * « Changer le décor » PAR LE STUDIO, AVEC LE TEMPS RÉEL COUPÉ.
 *
 * Histoire : le bug #618 laissait la grille de « Mes photos » figée sur
 * l'ancien fond tant qu'on ne sortait pas de la page, quand le temps réel de
 * la base ne poussait rien (ça arrive en vrai). Depuis le 27/11/2026 le
 * changement de décor se lance depuis le Studio (fiche → « Modifier la photo »
 * → « Plus d'outils » → « Changer le décor ») : on n'est donc plus devant la
 * grille pendant la retouche. Ce qui doit rester vrai pour la personne : en
 * revenant à « Mes photos » par le lien « Bibliothèque », SANS recharger la
 * page et sans temps réel, sa photo montre le nouveau décor.
 *
 * Ici on COUPE le WebSocket du temps réel, puis on vérifie, sans jamais
 * recharger :
 *   1. la photo d'essai envoyée apparaît dans la grille ;
 *   2. le décor se change depuis le Studio (appel Photoroom réel) ;
 *   3. de retour dans « Mes photos », la carte n'est pas restée « en cours »
 *      et sa fiche propose « Retouchée / Originale » (le nouveau décor est là).
 *
 * Coût : 1 crédit photo. Lundi seulement (ou FORCE_RT_COUPE=1 /
 * VISITE_PAYANTE=1), ordinateur seulement. Travaille sur une photo JETABLE
 * envoyée en début de test. Ménage vérifié : la photo d'essai est retirée, la
 * session Studio archivée ; s'il reste une trace, le test échoue
 * (menage-photos-studio.ts). Le 03/08 puis le 30/11/2026, la photo d'essai
 * était restée dans la bibliothèque : `carousel-mix-live` l'avait piochée.
 */

import { test, expect } from "./test-propre";
import * as path from "path";
import * as fs from "fs";
import { fileURLToPath } from "url";
import {
  etatCompte,
  menagePhotosStudio,
  NOM_PHOTO_ESSAI,
  ouvreOutilStudio,
  poseTemoinSansRechargement,
  retourBibliotheque,
  suiviStudio,
  temoinToujoursLa,
  type EtatCompte,
  type SuiviStudio,
} from "./menage-photos-studio";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(__dirname, "fixtures-cover-test.jpg");
const SHOTS = path.join(__dirname, "shots/retouche-rt-coupe");
fs.mkdirSync(SHOTS, { recursive: true });

let avant: EtatCompte | null = null;
let suivi: SuiviStudio | null = null;

// Le ménage tourne aussi quand le test casse en route, et fait ÉCHOUER le test
// si la bibliothèque ne revient pas à son nombre de photos de départ.
test.afterEach(async () => {
  if (!avant || !suivi) return;
  const [a, s] = [avant, suivi];
  avant = suivi = null;
  console.log(await menagePhotosStudio(s, a));
});

test("changer le décor par le Studio, temps réel coupé : Mes photos à jour sans recharger", async ({
  page,
  viewport,
}) => {
  const lundi = new Date().getDay() === 1;
  test.skip(!!process.env.VISITE_SANS_CREDIT, "VISITE_SANS_CREDIT : sonde payante écartée");
  test.skip(!lundi && !process.env.FORCE_RT_COUPE && !process.env.VISITE_PAYANTE, "lundi seulement (coût : 1 crédit par semaine)");
  test.skip((viewport?.width ?? 0) < 1024, "ordinateur seulement (coût Photoroom réel)");
  test.setTimeout(300_000);

  avant = await etatCompte();
  suivi = suiviStudio(page);
  console.log(`Compte test avant : ${avant.photos} photo(s), ${avant.sessions} session(s) Studio ouverte(s)`);

  // COUPE le temps réel : le WebSocket est intercepté et jamais relié au
  // serveur → ouvert côté page, mais AUCUN message ne descend. À poser AVANT
  // toute navigation.
  await page.routeWebSocket(/\/realtime\/v1\//, () => {
    /* volontairement muet : on n'appelle pas ws.connectToServer() */
  });

  await page.goto("/photos", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: /ma bibliothèque|mes photos/i }).first()).toBeVisible({ timeout: 15_000 });
  await poseTemoinSansRechargement(page);

  // 1. Photo jetable : envoi d'un fichier d'essai (sans crédit). Sa carte doit
  //    apparaître en place, sans temps réel.
  const carte = page.getByRole("button", { name: new RegExp(`^Ouvrir .*${NOM_PHOTO_ESSAI}`, "i") });
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("button", { name: /Ajouter des photos/i }).click(),
  ]);
  await chooser.setFiles(FIXTURE);
  await expect(carte, "la photo envoyée doit apparaître sans temps réel").toHaveCount(1, { timeout: 60_000 });

  // 2. Fiche → « Modifier la photo » → Studio → « Plus d'outils » → décor.
  await ouvreOutilStudio(page, carte, /Changer le décor/);
  const fenetre = page.getByRole("dialog", { name: /Changer le décor/i });
  await expect(fenetre).toBeVisible({ timeout: 10_000 });
  await fenetre.getByRole("textbox", { name: /Décris le décor que tu veux/i }).fill("fond studio beige lumineux, lumière douce");
  await page.screenshot({ path: path.join(SHOTS, "rt-1-fenetre.png") });
  await fenetre.getByRole("button", { name: /Générer le nouveau fond/i }).click();
  // Le message arrive quand le serveur a fini (jusqu'à 90 s) ; la fenêtre se ferme.
  await expect(page.getByText(/Nouveau décor prêt : ta photo est à jour dans Mes photos/i)).toBeVisible({ timeout: 150_000 });
  await expect(page.getByRole("button", { name: "Voir la photo", exact: true })).toBeVisible();
  await expect(fenetre).toBeHidden({ timeout: 10_000 });

  // 3. Retour à « Mes photos » par le lien du Studio, SANS rechargement et sans
  //    temps réel : la carte est prête et sa fiche montre la retouche.
  await retourBibliotheque(page);
  await expect(carte).toHaveCount(1, { timeout: 30_000 });
  await expect(page.getByText("Retouche en cours…")).toHaveCount(0, { timeout: 180_000 });
  // La vignette du nouveau décor est réellement chargée (pas un cadre vide ni
  // « Aperçu indisponible »).
  const vignette = page.getByRole("img", { name: new RegExp(NOM_PHOTO_ESSAI, "i") }).first();
  await expect
    .poll(() => vignette.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0).catch(() => false), {
      message: "la vignette retouchée doit s'afficher dans la grille sans recharger",
      timeout: 45_000,
    })
    .toBe(true);
  await page.screenshot({ path: path.join(SHOTS, "rt-2-grille.png"), fullPage: true });
  await carte.click();
  await expect(page.getByRole("button", { name: "Retouchée", exact: true }), "la fiche doit proposer « Retouchée / Originale »").toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Originale", exact: true })).toBeVisible();
  const grande = page.getByRole("img", { name: /\(retouchée\)$/ });
  await expect
    .poll(() => grande.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0).catch(() => false), {
      message: "la fiche doit afficher l'image retouchée",
      timeout: 45_000,
    })
    .toBe(true);
  await page.screenshot({ path: path.join(SHOTS, "rt-3-fiche.png") });
  await page.keyboard.press("Escape");
  expect(await temoinToujoursLa(page), "la page a été rechargée pendant le parcours").toBe(true);

  console.log("Temps réel coupé : décor changé par le Studio, Mes photos à jour sans recharger");
});
