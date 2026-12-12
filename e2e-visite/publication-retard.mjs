#!/usr/bin/env node
// Sonde « fusionné mais pas publié » — l'angle mort du 11/12/2026.
//
// Pourquoi elle existe : le front n'est mis en ligne que par le bouton Publish de
// Lovable. Le 11/12/2026, en publiant une montée de dépendances, on a découvert que
// 10 jours de fusions sur main n'étaient pas en ligne, et aucune routine ne le disait.
//
// Principe (zéro crédit, zéro login) : le build est reproductible (vérifié le 11/12 :
// le fichier principal servi en ligne est identique octet pour octet au `dist/` local).
// On compare donc le nom du fichier principal (`assets/index-<empreinte>.js`) de
// https://nowadays-assistant.fr à celui d'un build de main.
//   - identiques → le site est à jour ; on retient ce commit comme « dernier publié » ;
//   - différents → on compte les commits du front depuis le dernier publié connu,
//     et l'âge du plus ancien = depuis combien de jours une fusion attend.
// Seuil : 🟠 au-delà de 3 jours d'attente. Action : Publish Lovable (pas de vignette).
//
// Usage : node e2e-visite/publication-retard.mjs [--sans-build] [--en-ligne=index-XXX.js] [--etat=<fichier>]
// Lancée chaque lundi par code-health.mjs (bilan hebdo), depuis le worktree origin/main.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";

export const SITE = "https://nowadays-assistant.fr/";
export const SEUIL_JOURS = 3;
export const ETAT_PAR_DEFAUT = join(homedir(), ".nowadays-visite", "publication-etat.json");

// Fichiers qui changent le site servi. Les tests et le back (edges, migrations) n'en font pas partie.
export const CHEMINS_FRONT = [
  "src",
  "public",
  "index.html",
  "package.json",
  "bun.lock",
  "vite.config.ts",
  "tailwind.config.ts",
  "postcss.config.js",
  ":(exclude)src/test",
  ":(exclude,glob)**/*.test.*",
];

export function fichierPrincipal(html) {
  const m = /assets\/(index-[\w-]+\.js)/.exec(html || "");
  return m ? m[1] : null;
}

const JOUR = 86_400_000;

// Cœur pur, testé : décide de la ligne du rapport.
// entree = { enLigne, local, commitsEnAttente: [{sha, date}] | null, dernierFront: {sha, date} | null, maintenant }
export function rapport(entree) {
  const titre = "🚀 Site en ligne vs dernière version fusionnée (Publish Lovable)";
  const { enLigne, local, commitsEnAttente, dernierFront, maintenant } = entree;
  if (!enLigne || !local) {
    const quoi = !enLigne ? "site en ligne illisible" : "build local raté";
    return { lignes: [titre, `   non mesuré (${quoi})`], verdict: "NON_MESURE", joursAttente: null };
  }
  if (enLigne === local) {
    return { lignes: [titre, "   ✅ à jour : le site sert exactement la dernière version de main"], verdict: "OK", joursAttente: 0 };
  }
  let jours;
  let detail;
  if (commitsEnAttente && commitsEnAttente.length) {
    const plusAncien = commitsEnAttente.reduce((a, b) => (a.date < b.date ? a : b));
    jours = Math.floor((maintenant - plusAncien.date) / JOUR);
    detail = `${commitsEnAttente.length} commit(s) du front pas en ligne, le plus ancien attend depuis ${jours} j (${plusAncien.sha.slice(0, 9)})`;
  } else if (dernierFront) {
    // Dernier publié inconnu : on ne sait dire qu'un minimum (le commit le plus récent n'est pas en ligne).
    jours = Math.floor((maintenant - dernierFront.date) / JOUR);
    detail = `le site ne sert pas la dernière version ; au moins ${jours} j d'attente (dernier publié inconnu)`;
  } else {
    return { lignes: [titre, "   non mesuré (historique git illisible)"], verdict: "NON_MESURE", joursAttente: null };
  }
  if (jours > SEUIL_JOURS) {
    return {
      lignes: [titre, `   🟠 ${detail} → faire « Publish » dans Lovable`],
      verdict: "RETARD",
      joursAttente: jours,
    };
  }
  return { lignes: [titre, `   ✅ ${detail} (seuil ${SEUIL_JOURS} j)`], verdict: "OK", joursAttente: jours };
}

// ── Entrées/sorties ─────────────────────────────────────────────────────
function git(racine, args) {
  return execFileSync("git", args, { cwd: racine, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
}

function commits(racine, plage) {
  const sortie = git(racine, ["log", "--first-parent", "--format=%H %cI", plage, "--", ...CHEMINS_FRONT]);
  return sortie
    ? sortie.split("\n").map((l) => {
        const [sha, iso] = l.split(" ");
        return { sha, date: Date.parse(iso) };
      })
    : [];
}

function lireEtat(fichier) {
  try {
    return JSON.parse(readFileSync(fichier, "utf8"));
  } catch {
    return {};
  }
}

export async function mesurer(racine, { build = true, enLigneForce = null, fichierEtat = ETAT_PAR_DEFAUT, maintenant = Date.now() } = {}) {
  let enLigne = enLigneForce;
  if (!enLigne) {
    try {
      const rep = await fetch(SITE, { headers: { "cache-control": "no-cache" }, signal: AbortSignal.timeout(20_000) });
      enLigne = fichierPrincipal(await rep.text());
    } catch {
      enLigne = null;
    }
  }
  if (build) {
    try {
      execFileSync("bun", ["run", "build"], { cwd: racine, stdio: "ignore", timeout: 180_000 });
    } catch {
      /* lu ci-dessous : pas de dist = build raté */
    }
  }
  const dist = join(racine, "dist", "index.html");
  const local = existsSync(dist) ? fichierPrincipal(readFileSync(dist, "utf8")) : null;

  const tete = git(racine, ["rev-parse", "HEAD"]);
  const etat = lireEtat(fichierEtat);
  let commitsEnAttente = null;
  let dernierFront = null;
  try {
    if (etat.dernierPublie) {
      git(racine, ["merge-base", "--is-ancestor", etat.dernierPublie, tete]);
      commitsEnAttente = commits(racine, `${etat.dernierPublie}..${tete}`);
    }
  } catch {
    commitsEnAttente = null; // dernier publié plus dans l'historique (dépôt peu profond, réécriture)
  }
  try {
    dernierFront = commits(racine, "-1")[0] || null;
  } catch {
    dernierFront = null;
  }

  const res = rapport({ enLigne, local, commitsEnAttente, dernierFront, maintenant });
  if (res.verdict === "OK" && enLigne === local && !enLigneForce) {
    mkdirSync(dirname(fichierEtat), { recursive: true });
    writeFileSync(fichierEtat, JSON.stringify({ dernierPublie: tete, fichier: local, vuLe: new Date(maintenant).toISOString() }, null, 2));
  }
  return res;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const arg = (nom) => process.argv.find((a) => a.startsWith(`--${nom}=`))?.split("=")[1] ?? null;
  const racine = join(dirname(new URL(import.meta.url).pathname), "..");
  const res = await mesurer(racine, {
    build: !process.argv.includes("--sans-build"),
    enLigneForce: arg("en-ligne"),
    fichierEtat: arg("etat") || ETAT_PAR_DEFAUT,
  });
  console.log(res.lignes.join("\n"));
}
