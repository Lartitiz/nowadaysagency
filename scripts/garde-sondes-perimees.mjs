#!/usr/bin/env node
// Garde « sondes périmées » (30/11/2026). Zéro réseau, zéro crédit.
//
// Pour chaque libellé (getByRole name, getByText, getByLabel, getByPlaceholder)
// ou data-testid cherché par une sonde de e2e-visite/, vérifie qu'il existe
// encore quelque part dans src/. Sinon : la sonde est périmée (écran renommé ou
// retiré) et elle se trouvera rouge ou sautée à la prochaine visite.
//
// Référence figée : scripts/garde-sondes-perimees.baseline.json liste les
// manques déjà connus (textes venus de l'IA ou de la base, etc.). Seul ce qui
// n'y est pas fait échouer la CI : « sonde X ligne N cherche Y ».
//
// Usage :
//   node scripts/garde-sondes-perimees.mjs                 # contrôle (sortie 1 si nouveau manque)
//   node scripts/garde-sondes-perimees.mjs --root <dossier> # autre racine (ex. un ancien commit)
//   node scripts/garde-sondes-perimees.mjs --probes-root <dossier> # sondes d'un côté, src de l'autre
//   node scripts/garde-sondes-perimees.mjs --all           # tout afficher, baseline ignorée
//   node scripts/garde-sondes-perimees.mjs --write-baseline # fige l'existant
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const ICI = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(ICI, "..");
const BASELINE = path.join(ICI, "garde-sondes-perimees.baseline.json");

export const norm = (s) =>
  s.toLowerCase().replace(/[’‘`]/g, "'").replace(/ | /g, " ").replace(/\s+/g, " ");

export function* walk(dir, ok) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === "results" || e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p, ok);
    else if (ok(e.name)) yield p;
  }
}

/** Texte de src/ + index.html, normalisé : le « stock » de tout ce qui peut s'afficher ou s'étiqueter. */
export function chargerCorpus(root) {
  const parts = [];
  for (const f of walk(path.join(root, "src"), (n) => /\.(tsx?|json|md)$/.test(n) && !/\.(test|spec)\./.test(n))) {
    parts.push(fs.readFileSync(f, "utf8"));
  }
  const idx = path.join(root, "index.html");
  if (fs.existsSync(idx)) parts.push(fs.readFileSync(idx, "utf8"));
  return corpusDe(parts.join("\n"));
}

export function corpusDe(brut) {
  // Gabarits : texte fixe qui précède un morceau calculé (`Voir la story ${i + 1}`, « Étape {n} sur 4 »,
  // data-testid={`creer-channel-${id}`}). Une sonde qui cherche « Voir la story 2 » est servie par « voir la story ».
  const gabarits = new Set();
  const re = /([^\n`"'<>{}$]{0,60})(?:\$\{[^}\n]{0,80}\}|\{[^{}\n]{1,80}\})/g;
  let m;
  while ((m = re.exec(brut))) {
    const avant = norm(m[1]).replace(/^.*[=>]\s?/, "");
    if (avant.trim().length >= 5) gabarits.add(avant);
  }
  // Entités JSX / HTML courantes + apostrophes échappées.
  return { texte: norm(brut.replace(/&apos;|&#39;|&rsquo;/g, "'").replace(/&nbsp;/g, " ").replace(/\\'/g, "'")), gabarits: [...gabarits] };
}

// ---- Extraction des appels dans une sonde -------------------------------------------------

const APPELS = /\b(getByRole|getByText|getByLabel|getByPlaceholder|getByTestId)\s*\(/g;

function argsEquilibres(src, debut) {
  let depth = 1, i = debut, q = null;
  for (; i < src.length && depth > 0; i++) {
    const c = src[i];
    if (q) {
      if (c === "\\") i++;
      else if (c === q) q = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") q = c;
    else if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "/" && /[(,:\s]/.test(src[debut + (i - debut) - 1] ?? "")) {
      // littéral regex : on saute jusqu'au / fermant
      let j = i + 1, classe = false;
      for (; j < src.length; j++) {
        if (src[j] === "\\") j++;
        else if (src[j] === "[") classe = true;
        else if (src[j] === "]") classe = false;
        else if (src[j] === "/" && !classe) break;
        else if (src[j] === "\n") { j = i; break; }
      }
      if (j > i) i = j;
    }
  }
  return src.slice(debut, i - 1);
}

/** Premier littéral (chaîne ou regex) après `depart` dans `texte`. */
function premierLitteral(texte) {
  const m = texte.match(/^\s*(?:(["'])((?:\\.|(?!\1).)*)\1|`((?:\\.|[^`])*)`|\/((?:\\.|\[(?:\\.|[^\]])*\]|[^/\n\\[])+)\/([a-z]*))/);
  if (!m) return null;
  if (m[1]) return { type: "str", valeur: m[2].replace(/\\(.)/g, "$1") };
  if (m[3] !== undefined) return m[3].includes("${") ? null : { type: "str", valeur: m[3] };
  return { type: "re", valeur: m[4], flags: m[5] };
}

export function extraireSondes(src) {
  const sorties = [];
  let m;
  APPELS.lastIndex = 0;
  while ((m = APPELS.exec(src))) {
    const methode = m[1];
    const debut = m.index + m[0].length;
    const args = argsEquilibres(src, debut);
    let lit = null;
    if (methode === "getByRole") {
      const n = args.match(/\bname\s*:\s*/);
      if (n) lit = premierLitteral(args.slice(n.index + n[0].length));
    } else {
      lit = premierLitteral(args);
    }
    if (!lit) continue;
    const ligne = src.slice(0, m.index).split("\n").length;
    sorties.push({ methode, ligne, ...lit });
  }
  // data-testid écrits en sélecteur CSS : locator('[data-testid="x"]')
  const re = /data-testid(?:\^|\*|\$)?=\\?["']([^"'\\\]]+)/g;
  while ((m = re.exec(src))) {
    // Sélecteur à alternatives (« a, b ») : l'autre branche peut suffire, ce n'est pas une sonde périmée.
    const ligneTexte = src.slice(src.lastIndexOf("\n", m.index) + 1, src.indexOf("\n", m.index));
    if (/data-testid[^,]*"\]?\s*,/.test(ligneTexte) || /,\s*[a-z[][^,]*$/.test(ligneTexte.slice(ligneTexte.indexOf(m[1])))) continue;
    sorties.push({ methode: "testid-css", ligne: src.slice(0, m.index).split("\n").length, type: "str", valeur: m[1] });
  }
  return sorties;
}

// ---- Présence dans src/ -------------------------------------------------------------------

/** Les morceaux de texte fixe d'une regex, par branche. */
export function fragmentsRegex(source) {
  const brut = source
    .replace(/\\([.'\/\-"!?,:;()[\]{}|+*^$])/g, (_, c) => (/[.'\/\-"!?,:;]/.test(c) ? c : "\u0000"))
    .replace(/\\[sS]/g, " ")
    .replace(/\\[bBdDwW]/g, "\u0000")
    .replace(/\(\?[:=!]/g, "(")
    .replace(/\[(?:[^\]\\]|\\.)*\]/g, "\u0000");
  const branches = brut.split("|");
  return branches.map((b) => {
    const morceaux = b.split(/[\u0000^$()*+?{}.]+/).map((x) => x.trim()).filter(Boolean);
    morceaux.sort((a, c) => c.length - a.length);
    return morceaux[0] ?? "";
  });
}

export function presente(sonde, corpus) {
  const v = sonde.valeur;
  const entier = (n) => corpus.texte.includes(n) || corpus.gabarits.some((g) => n.includes(g));
  // Un nom accessible colle souvent deux textes voisins (« Instagram » + « Carrousel, Reel, Story, Post ») :
  // on accepte un libellé coupé en deux au niveau d'un espace si chaque moitié existe.
  const vu = (t) => {
    const n = norm(t).trim();
    if (entier(n)) return true;
    for (let i = n.indexOf(" "); i > 0; i = n.indexOf(" ", i + 1)) {
      const g = n.slice(0, i).trim(), d = n.slice(i + 1).trim();
      // La moitié gauche doit être un texte COMPLET (entre guillemets ou balises), la droite en commencer un.
      if (g.length >= 4 && d.length >= 4 && /["'`>]/.test(corpus.texte[0] ?? "") !== null &&
          [..."\"'`>"].some((a) => [..."\"'`<{"].some((b) => corpus.texte.includes(a + g + b))) &&
          [..."\"'`>"].some((a) => corpus.texte.includes(a + d))) return true;
    }
    return false;
  };
  if (sonde.type === "str") return vu(v);
  const branches = fragmentsRegex(v).filter((f) => f.length >= 3);
  if (branches.length === 0) return true; // regex sans texte fixe : rien à vérifier
  return branches.some((f) => vu(f));
}

// ---- Programme ----------------------------------------------------------------------------

export function controler({ rootSondes, rootSrc }) {
  const corpus = chargerCorpus(rootSrc);
  const manques = [];
  const dossier = path.join(rootSondes, "e2e-visite");
  for (const f of walk(dossier, (n) => /\.(ts|mjs)$/.test(n))) {
    const src = fs.readFileSync(f, "utf8");
    for (const s of extraireSondes(src)) {
      if (s.methode === "getByText" || s.methode === "getByRole" || s.methode === "getByLabel" || s.methode === "getByPlaceholder" || s.methode === "getByTestId" || s.methode === "testid-css") {
        if (!presente(s, corpus)) {
          manques.push({
            sonde: path.relative(rootSondes, f),
            ligne: s.ligne,
            appel: s.methode,
            cherche: s.type === "re" ? `/${s.valeur}/${s.flags ?? ""}` : JSON.stringify(s.valeur),
          });
        }
      }
    }
  }
  return manques;
}

const cle = (m) => `${m.sonde} | ${m.appel} | ${m.cherche}`;

function main() {
  const a = process.argv.slice(2);
  const val = (nom) => { const i = a.indexOf(nom); return i >= 0 ? path.resolve(a[i + 1]) : null; };
  const root = val("--root") ?? REPO;
  const rootSondes = val("--probes-root") ?? root;
  const manques = controler({ rootSondes, rootSrc: root });

  if (a.includes("--write-baseline")) {
    const cles = [...new Set(manques.map(cle))].sort();
    fs.writeFileSync(BASELINE, JSON.stringify({ commentaire: "Manques connus (texte venu de l'IA, de la base, ou d'un état que seule la visite voit). Généré par --write-baseline.", manques: cles }, null, 2) + "\n");
    console.log(`Référence figée : ${cles.length} manque(s) connu(s) → ${path.relative(REPO, BASELINE)}`);
    return;
  }
  const connus = new Set(fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, "utf8")).manques : []);
  const nouveaux = a.includes("--all") ? manques : manques.filter((m) => !connus.has(cle(m)));
  if (nouveaux.length === 0) {
    console.log(`✅ Sondes de la visite : tous les libellés et data-testid cherchés existent encore dans src/ (${manques.length} manque(s) connu(s) en référence).`);
    return;
  }
  console.log(`🟠 ${nouveaux.length} sonde(s) cherche(nt) un libellé ou un data-testid qui n'existe plus dans src/ :`);
  for (const m of nouveaux) console.log(`  - ${m.sonde}:${m.ligne}  ${m.appel}  ${m.cherche}`);
  console.log("\nSoit la sonde est périmée (écran renommé ou retiré) : la mettre à jour dans cette même demande de fusion.\nSoit le texte vient de l'IA ou de la base : l'ajouter à la référence (node scripts/garde-sondes-perimees.mjs --write-baseline).");
  process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
