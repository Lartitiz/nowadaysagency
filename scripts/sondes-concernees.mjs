#!/usr/bin/env node
// « Sondes concernées » (30/11/2026) : à partir des fichiers modifiés d'une branche, liste les
// sondes de e2e-visite/ SANS crédit qui passent par ces écrans, et les lance contre une version
// locale de la branche. Ne lance JAMAIS les sondes payantes (liste SPECS_PAYANTES lue dans
// playwright.visite.config.ts), ni cold-smoke, ni e2e-visite/qa/.
//
//   node scripts/sondes-concernees.mjs                  # liste + lance (construit la branche, la sert, joue les sondes)
//   node scripts/sondes-concernees.mjs --liste          # liste seulement, ne lance rien
//   node scripts/sondes-concernees.mjs --url http://localhost:5173   # un serveur déjà lancé (ex. `npm run dev`)
//   node scripts/sondes-concernees.mjs --dev            # sert avec `vite` au lieu du build (plus rapide, moins fidèle)
//   options : --base origin/main  --port 4173  --bureau (écarte le mobile)  --seulement <fragment de nom> (ne jouer que celles-là)
//
// Le garde-fou e2e-visite/garde-base.ts (une seule batterie à la fois, base pas lente) s'applique
// de lui-même : il tourne au démarrage de la batterie (sonde-setup.ts).
//
// Comment une sonde est rattachée à un écran : ses libellés et data-testid sont retrouvés dans
// src/ (mêmes règles que garde-sondes-perimees.mjs) ; la sonde est « concernée » si un de ces
// fichiers est un fichier modifié, ou en reçoit/en donne à un fichier modifié par les imports.
import { execFileSync, spawn } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { corpusDe, extraireSondes, presente, walk } from "./garde-sondes-perimees.mjs";

const ICI = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(ICI, "..");
const LIBELLE_COMMUN = 3; // au-delà, le libellé est trop courant pour désigner un écran
const HUB = 25; // un fichier importé par plus de fichiers que ça (utils, ui/) ne relie plus rien
const PROFONDEUR = 1; // pas d'imports suivis : le fichier des libellés et celui qui change doivent être voisins

// ---- Pures (testées) ------------------------------------------------------------------------

/** La regex des sondes payantes, lue dans la config (une seule source de vérité). */
export function lireSpecsPayantes(configTs) {
  const m = configTs.match(/const SPECS_PAYANTES\s*=\s*\/([^\n]+?)\/[a-z]*;/);
  return m ? new RegExp(m[1].replace(/\\\//g, "/")) : null;
}

export function estSondeSansCredit(fichier, payantes) {
  if (!/^e2e-visite\/[^/]+\.spec\.ts$/.test(fichier)) return false; // qa/ et sous-dossiers : jamais
  if (/cold-smoke\.spec\.ts/.test(fichier)) return false;
  return !payantes.test(fichier);
}

const RE_IMPORT = /(?:from\s+|import\s*\(\s*|import\s+)["']([^"']+)["']/g;

/** Les fichiers de src/ qu'un fichier importe (alias @/ et chemins relatifs). */
export function importsDe(fichier, texte, existe) {
  const sorties = [];
  let m;
  RE_IMPORT.lastIndex = 0;
  while ((m = RE_IMPORT.exec(texte))) {
    let cible = null;
    if (m[1].startsWith("@/")) cible = "src/" + m[1].slice(2);
    else if (m[1].startsWith(".")) cible = path.posix.normalize(path.posix.join(path.posix.dirname(fichier), m[1]));
    if (!cible) continue;
    for (const c of [cible + ".tsx", cible + ".ts", cible + "/index.tsx", cible + "/index.ts", cible]) {
      if (existe(c)) { sorties.push(c); break; }
    }
  }
  return sorties;
}

/** Ce que `depart` atteint en suivant les imports sur `profondeur` pas, sans traverser les fichiers « hub ». */
export function fermeture(depart, voisins, hubs, profondeur = PROFONDEUR) {
  const vus = new Set([depart]);
  let front = [depart];
  for (let p = 0; p < profondeur && front.length; p++) {
    const suite = [];
    for (const f of front) {
      for (const v of voisins.get(f) ?? []) {
        if (vus.has(v)) continue;
        vus.add(v);
        if (!hubs.has(v)) suite.push(v);
      }
    }
    front = suite;
  }
  return vus;
}

/**
 * @param modifies fichiers modifiés (chemins depuis la racine)
 * @param fichiersDeSonde Map sonde → fichiers de src/ où ses libellés se trouvent
 * @param importes Map fichier → fichiers qu'il importe
 */
export function sondesConcernees({ modifies, fichiersDeSonde, importes }) {
  const importeurs = new Map();
  for (const [f, deps] of importes) for (const d of deps) (importeurs.get(d) ?? importeurs.set(d, new Set()).get(d)).add(f);
  const hubs = new Set([...importeurs].filter(([, s]) => s.size > HUB).map(([f]) => f));
  const modifs = new Set(modifies);
  const concernees = [];
  for (const [sonde, fichiers] of fichiersDeSonde) {
    let raison = null;
    if (modifs.has(sonde)) raison = "la sonde elle-même est modifiée";
    for (const f of fichiers) {
      if (raison) break;
      if (modifs.has(f)) { raison = `${f} (modifié) contient ses libellés`; break; }
      const descend = fermeture(f, importes, hubs); // ce que l'écran de la sonde affiche
      const monte = fermeture(f, importeurs, hubs); // les écrans qui l'affichent
      const touche = modifies.find((c) => descend.has(c) || monte.has(c));
      if (touche) raison = `${f} (ses libellés) est relié à ${touche} (modifié)`;
    }
    if (raison) concernees.push({ sonde, raison });
  }
  return concernees;
}

// ---- Programme ------------------------------------------------------------------------------

const git = (...args) => execFileSync("git", args, { cwd: REPO, encoding: "utf8" }).trim();

function fichiersModifies(base) {
  const noms = new Set();
  for (const sortie of [git("diff", "--name-only", `${base}...HEAD`), git("diff", "--name-only", "HEAD"), git("ls-files", "--others", "--exclude-standard")]) {
    for (const n of sortie.split("\n")) if (n) noms.add(n);
  }
  return [...noms];
}

function carteDesSondes(payantes) {
  const fichiersSrc = [...walk(path.join(REPO, "src"), (n) => /\.(tsx?)$/.test(n) && !/\.(test|spec)\./.test(n))].map((f) => path.relative(REPO, f));
  const textes = new Map(fichiersSrc.map((f) => [f, fs.readFileSync(path.join(REPO, f), "utf8")]));
  const corpus = new Map([...textes].map(([f, t]) => [f, corpusDe(t)]));
  const existe = (c) => textes.has(c);
  const importes = new Map([...textes].map(([f, t]) => [f, importsDe(f, t, existe)]));
  const fichiersDeSonde = new Map();
  const toutes = [];
  const dossier = path.join(REPO, "e2e-visite");
  for (const nom of fs.readdirSync(dossier)) {
    const rel = `e2e-visite/${nom}`;
    if (!/\.spec\.ts$/.test(nom)) continue;
    toutes.push(rel);
    const src = fs.readFileSync(path.join(REPO, rel), "utf8");
    const fichiers = new Set();
    for (const s of extraireSondes(src)) {
      const trouves = [...corpus].filter(([, c]) => presente(s, c)).map(([f]) => f);
      // Un libellé trouvé dans beaucoup de fichiers (« Suivant », « Annuler ») ne dit rien d'un écran.
      if (trouves.length <= LIBELLE_COMMUN) trouves.forEach((f) => fichiers.add(f));
    }
    if (estSondeSansCredit(rel, payantes)) fichiersDeSonde.set(rel, [...fichiers]);
  }
  return { importes, fichiersDeSonde, toutes };
}

function main() {
  const a = process.argv.slice(2);
  const val = (nom, defaut) => { const i = a.indexOf(nom); return i >= 0 ? a[i + 1] : defaut; };
  const base = val("--base", "origin/main");
  const port = val("--port", "4173");
  const payantes = lireSpecsPayantes(fs.readFileSync(path.join(REPO, "playwright.visite.config.ts"), "utf8"));
  if (!payantes) { console.error("🛑 SPECS_PAYANTES introuvable dans playwright.visite.config.ts : je ne lance rien."); process.exit(2); }

  const modifies = fichiersModifies(base);
  const { importes, fichiersDeSonde, toutes } = carteDesSondes(payantes);
  const seulement = val("--seulement", null);
  const concernees = sondesConcernees({ modifies, fichiersDeSonde, importes }).filter((c) => !seulement || c.sonde.includes(seulement));
  const payantesConcernees = toutes.filter((t) => !estSondeSansCredit(t, payantes) && /\.spec\.ts$/.test(t)).filter((t) => modifies.some((m) => m === t));

  console.log(`Fichiers modifiés depuis ${base} : ${modifies.length}`);
  if (concernees.length === 0) {
    console.log("Aucune sonde SANS crédit ne passe par ces écrans : rien à lancer.");
    console.log("(Ça ne veut pas dire que rien ne peut casser : voir « ce que ce garde-fou ne voit pas » dans e2e-visite/README.md.)");
    return;
  }
  console.log(`${concernees.length} sonde(s) sans crédit concernée(s) :`);
  for (const c of concernees) console.log(`  - ${c.sonde} : ${c.raison}`);
  if (payantesConcernees.length) console.log(`Payantes modifiées (NON lancées) : ${payantesConcernees.join(", ")}`);
  if (a.includes("--liste")) return;

  lancer({ fichiers: concernees.map((c) => c.sonde), port, url: val("--url", null), dev: a.includes("--dev"), bureau: a.includes("--bureau") }).then((code) => process.exit(code));
}

/** Un worktree n'a ni node_modules ni .env : on les emprunte au clone principal (jamais copiés dans git). */
function emprunterAuClone() {
  const principal = path.resolve(REPO, git("rev-parse", "--git-common-dir"), "..");
  if (principal === REPO) return;
  for (const nom of ["node_modules", ".env", ".env.visite.local"]) {
    const src = path.join(principal, nom), dst = path.join(REPO, nom);
    if (fs.existsSync(src) && !fs.existsSync(dst)) fs.symlinkSync(src, dst);
  }
}

async function attendre(url, delaiMs) {
  const fin = Date.now() + delaiMs;
  while (Date.now() < fin) {
    try { if ((await fetch(url)).ok) return true; } catch { /* pas encore */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

async function lancer({ fichiers, port, url, dev, bureau }) {
  emprunterAuClone();
  let serveur = null;
  let base = url;
  const bin = path.join(REPO, "node_modules/.bin");
  if (!base) {
    base = `http://localhost:${port}`;
    if (!dev) {
      console.log("Construction de la branche (vite build)…");
      execFileSync(path.join(bin, "vite"), ["build"], { cwd: REPO, stdio: "inherit" });
    }
    serveur = spawn(path.join(bin, "vite"), dev ? ["--port", port, "--strictPort"] : ["preview", "--port", port, "--strictPort"], { cwd: REPO, stdio: "ignore" });
    if (!(await attendre(base, 60_000))) { serveur.kill(); console.error(`🛑 Le serveur local n'a pas répondu sur ${base}.`); return 2; }
  }
  console.log(`Sondes jouées contre ${base} (VISITE_SANS_CREDIT=1 : aucune sonde payante).`);
  const args = ["playwright", "test", "-c", "playwright.visite.config.ts", ...(bureau ? ["--project=desktop"] : []), ...fichiers];
  const enfant = spawn("npx", args, { cwd: REPO, stdio: "inherit", env: { ...process.env, VISITE_BASE_URL: base, VISITE_SANS_CREDIT: "1" } });
  const code = await new Promise((r) => enfant.on("exit", (c) => r(c ?? 1)));
  serveur?.kill();
  console.log(code === 0 ? "✅ Sondes concernées : toutes vertes." : "🟠 Sondes concernées : au moins une est rouge (voir plus haut).");
  return code;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
