/**
 * Fond blanc pour la boutique (packshot), EN PASSANT PAR LE STUDIO.
 *
 * Parcours (depuis le 27/11/2026, une seule porte pour modifier une photo) :
 * /photos → fiche d'une photo → « Modifier la photo » → Studio → « Plus
 * d'outils » → « Fond blanc pour ma boutique » → « Générer le packshot »
 * (1 crédit, appel Photoroom réel) → aperçu → rangé tout seul dans « Mes
 * photos » → « C'est bon, terminer » → « Voir la photo » dans le message de
 * fin → la fiche du fond blanc s'ouvre dans « Mes photos », sans jamais
 * recharger la page.
 *
 * Ordinateur seulement, lundi seulement (SPECS_PAYANTES). Ménage vérifié : le
 * fond blanc créé est retiré et la session Studio ouverte par le test est
 * archivée ; s'il reste une trace, le test échoue (menage-photos-studio.ts).
 */

import { test, expect } from "./test-propre";
import * as path from "path";
import * as fs from "fs";
import { fileURLToPath } from "url";
import {
  etatCompte,
  menagePhotosStudio,
  ouvreOutilStudio,
  poseTemoinSansRechargement,
  suiviStudio,
  temoinToujoursLa,
  type EtatCompte,
  type SuiviStudio,
} from "./menage-photos-studio";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = path.join(__dirname, "shots/packshot");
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

test("fond blanc par le Studio : généré, rangé, visible dans Mes photos sans recharger", async ({ page, viewport }) => {
  test.skip((viewport?.width ?? 0) < 1024, "ordinateur seulement (coût : 1 crédit + 1 appel Photoroom)");
  test.setTimeout(300_000);

  avant = await etatCompte();
  suivi = suiviStudio(page);
  console.log(`Compte test avant : ${avant.photos} photo(s), ${avant.sessions} session(s) Studio ouverte(s)`);

  await page.goto("/photos", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: /ma bibliothèque|mes photos/i }).first()).toBeVisible({ timeout: 15_000 });
  await poseTemoinSansRechargement(page);

  // Une photo prête de la bibliothèque, qui n'est ni un ancien fond blanc ni
  // une photo d'essai.
  const cartes = page.getByRole("button", { name: /^Ouvrir / });
  const packshots = page.getByRole("button", { name: /^Ouvrir .*packshot/i });
  await expect(cartes.first(), "Aucune photo prête dans la bibliothèque du compte test").toBeVisible({ timeout: 15_000 });
  const nbCartes = await cartes.count();
  const nbPackshots = await packshots.count();
  const source = page.getByRole("button", { name: /^Ouvrir (?!.*(packshot|cover-test))/i }).first();
  console.log(`Photo de départ : ${await source.getAttribute("aria-label")}`);

  await ouvreOutilStudio(page, source, /Fond blanc pour ma boutique/);

  // La fenêtre du fond blanc : photo chargée, puis génération.
  const fenetre = page.getByRole("dialog", { name: /Une photo pour mon e-commerce/i });
  await expect(fenetre).toBeVisible({ timeout: 10_000 });
  const generer = fenetre.getByRole("button", { name: /Générer le packshot/i });
  await expect(generer).toBeEnabled({ timeout: 30_000 });
  await page.screenshot({ path: path.join(SHOTS, "packshot-1-fenetre.png") });
  await generer.click();

  // Photoroom : jusqu'à 60 s + 1 nouvel essai côté serveur.
  await expect(fenetre.getByRole("img", { name: "Aperçu du packshot" })).toBeVisible({ timeout: 150_000 });
  await page.screenshot({ path: path.join(SHOTS, "packshot-2-resultat.png") });

  // L'image payée est rangée avant tout clic ; le bouton ne fait que fermer.
  await expect(fenetre.getByText("Déjà rangé dans Mes photos")).toBeVisible({ timeout: 30_000 });
  await fenetre.getByRole("button", { name: /C'est bon, terminer/i }).click();
  await expect(page.getByText("Ton packshot est dans Mes photos")).toBeVisible({ timeout: 30_000 });

  // Le message de fin porte « Voir la photo » (30/11/2026 : on restait dans le
  // Studio sur une conversation vide, sans rien qui mène à la photo payée). Il
  // ouvre « Mes photos » sur la fiche du nouveau fond blanc, SANS rechargement :
  // la grille a une carte de plus, un fond blanc de plus.
  await page.getByRole("button", { name: "Voir la photo", exact: true }).click();
  await page.waitForURL((u) => u.pathname === "/photos", { timeout: 15_000 });
  const fiche = page.getByRole("dialog", { name: /packshot/i });
  await expect(fiche, "« Voir la photo » doit ouvrir la fiche du nouveau fond blanc").toBeVisible({ timeout: 30_000 });
  await expect(fiche.getByRole("button", { name: "Modifier la photo" })).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, "packshot-3-fiche.png") });
  await page.keyboard.press("Escape");
  await expect(packshots, "Le fond blanc doit apparaître dans Mes photos sans recharger").toHaveCount(nbPackshots + 1, { timeout: 30_000 });
  await expect(cartes).toHaveCount(nbCartes + 1, { timeout: 10_000 });
  expect(await temoinToujoursLa(page), "la page a été rechargée pendant le parcours").toBe(true);
  await page.screenshot({ path: path.join(SHOTS, "packshot-4-grille.png"), fullPage: true });

  console.log("Fond blanc par le Studio : généré, rangé, visible dans Mes photos sans recharger");
});
