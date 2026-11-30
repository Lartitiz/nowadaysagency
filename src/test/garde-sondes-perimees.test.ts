import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { controler, corpusDe, extraireSondes, fragmentsRegex, presente } from "../../scripts/garde-sondes-perimees.mjs";
import { estSondeSansCredit, fermeture, importsDe, lireSpecsPayantes, sondesConcernees } from "../../scripts/sondes-concernees.mjs";

// 30/11/2026 : après 116 fusions en trois jours, la visite du lundi a trouvé 5 sondes périmées
// (carte LinkedIn renommée par #2232, bouton « Préparer / modifier » caché par #2139). Même leçon
// que les 24/11 et 27/11. Ces deux garde-fous les font voir AVANT la fusion, sans réseau ni crédit.

const RACINE = path.resolve(__dirname, "../..");

describe("garde « sondes périmées » : les libellés qu'une sonde cherche existent encore dans src/", () => {
  it("la CI nomme la sonde et la ligne quand un libellé disparaît (aucun nouveau manque par rapport à la référence)", () => {
    const manques = controler({ rootSondes: RACINE, rootSrc: RACINE });
    const connus = new Set<string>(JSON.parse(fs.readFileSync(path.join(RACINE, "scripts/garde-sondes-perimees.baseline.json"), "utf8")).manques);
    const nouveaux = manques.filter((m: { sonde: string; appel: string; cherche: string }) => !connus.has(`${m.sonde} | ${m.appel} | ${m.cherche}`));
    expect(
      nouveaux.map((m: { sonde: string; ligne: number; appel: string; cherche: string }) => `${m.sonde}:${m.ligne} ${m.appel} ${m.cherche}`),
      "Une sonde de e2e-visite/ cherche un libellé ou un data-testid qui n'existe plus dans src/. Mets la sonde à jour dans cette même demande de fusion (ou, si le texte vient de l'IA ou de la base, ajoute-le à la référence : node scripts/garde-sondes-perimees.mjs --write-baseline).",
    ).toEqual([]);
  });

  it("rejoue #2232 : la carte « LinkedIn Post ou carrousel » devient « Post, carrousel ou vidéo » → la sonde est signalée", () => {
    const sondes = extraireSondes(`const liCard = page.getByRole("button", { name: /LinkedIn Post ou carrousel/i });`);
    expect(sondes).toHaveLength(1);
    const avant = corpusDe(`{ id: "linkedin", label: "LinkedIn", desc: "Post ou carrousel" }`);
    const apres = corpusDe(`{ id: "linkedin", label: "LinkedIn", desc: "Post, carrousel ou vidéo" }`);
    expect(presente(sondes[0], avant)).toBe(true);
    expect(presente(sondes[0], apres)).toBe(false);
  });

  it("un nom accessible qui colle deux textes voisins (titre + description) n'est pas un faux manque", () => {
    const corpus = corpusDe(`{ label: "Instagram", desc: "Carrousel, Reel, Story, Post" }`);
    const [s] = extraireSondes(`page.getByRole("button", { name: /Instagram Carrousel, Reel, Story, Post/i })`);
    expect(presente(s, corpus)).toBe(true);
  });

  it("un libellé construit (`Voir la story ${i + 1}`, data-testid={`creer-channel-${id}`}) est reconnu", () => {
    const corpus = corpusDe("<b aria-label={`Voir la story ${i + 1}`} data-testid={`creer-channel-${ch.id}`} />");
    for (const code of [`page.getByRole("button", { name: "Voir la story 2" })`, `page.getByTestId("creer-channel-instagram")`]) {
      expect(presente(extraireSondes(code)[0], corpus)).toBe(true);
    }
  });

  it("lit les getByRole/getByText/getByTestId, les regex, et saute les valeurs calculées", () => {
    const code = `
      page.getByText(/^Story$/, { exact: true });
      page.getByRole("button", { name: /^(suivant|continuer)$/i });
      page.getByTestId(\`x-\${id}\`);
      page.getByText(variable);`;
    const s = extraireSondes(code);
    expect(s.map((x: { methode: string; valeur: string }) => `${x.methode}:${x.valeur}`)).toEqual(["getByText:^Story$", "getByRole:^(suivant|continuer)$"]);
    expect(fragmentsRegex("^(suivant|continuer)$").sort()).toEqual(["continuer", "suivant"]);
  });
});

describe("« sondes concernées » : lancer seulement les sondes sans crédit qui passent par les écrans modifiés", () => {
  const config = fs.readFileSync(path.join(RACINE, "playwright.visite.config.ts"), "utf8");
  const payantes = lireSpecsPayantes(config) as RegExp;

  it("lit la liste des sondes payantes dans la config, sans en avaler d'autres", () => {
    expect(payantes).toBeInstanceOf(RegExp);
    expect(estSondeSansCredit("e2e-visite/packshot-live.spec.ts", payantes)).toBe(false);
    expect(estSondeSansCredit("e2e-visite/perf-carousel.spec.ts", payantes)).toBe(false);
    expect(estSondeSansCredit("e2e-visite/retouche-realtime-coupe.spec.ts", payantes)).toBe(true);
    expect(estSondeSansCredit("e2e-visite/publish-gate-live.spec.ts", payantes)).toBe(true);
  });

  it("n'accepte jamais cold-smoke, les tests manuels qa/, ni un fichier qui n'est pas une sonde", () => {
    expect(estSondeSansCredit("e2e-visite/cold-smoke.spec.ts", payantes)).toBe(false);
    expect(estSondeSansCredit("e2e-visite/qa/qa-stories-sauvegarde.spec.ts", payantes)).toBe(false);
    expect(estSondeSansCredit("e2e-visite/garde-base.ts", payantes)).toBe(false);
  });

  it("aucun nom de la liste payante de la config ne manque dans e2e-visite/ (la liste n'est pas périmée elle-même)", () => {
    const noms = (config.match(/const SPECS_PAYANTES\s*=\s*\n?\s*\/\(([^)]+)\)/)?.[1] ?? "").split("|");
    expect(noms.length).toBeGreaterThan(5);
    for (const n of noms) expect(fs.existsSync(path.join(RACINE, "e2e-visite", `${n}.spec.ts`)), n).toBe(true);
  });

  it("suit les imports (alias @/ et relatifs)", () => {
    const existe = (c: string) => ["src/components/a.tsx", "src/lib/b.ts"].includes(c);
    expect(importsDe("src/pages/P.tsx", `import A from "@/components/a"; import { b } from "../lib/b";`, existe)).toEqual(["src/components/a.tsx", "src/lib/b.ts"]);
  });

  it("rattache une sonde aux fichiers modifiés (direct, ou voisin par un import), sans traverser les fichiers partagés", () => {
    const importes = new Map([
      ["src/pages/Photos.tsx", ["src/components/Detail.tsx", "src/lib/utils.ts"]],
      ["src/components/Detail.tsx", ["src/lib/utils.ts"]],
      ["src/pages/Autre.tsx", ["src/lib/utils.ts"]],
    ]);
    const fichiersDeSonde = new Map([
      ["e2e-visite/retouche.spec.ts", ["src/components/Detail.tsx"]],
      ["e2e-visite/autre.spec.ts", ["src/pages/Autre.tsx"]],
    ]);
    const r = sondesConcernees({ modifies: ["src/pages/Photos.tsx"], fichiersDeSonde, importes });
    expect(r.map((x: { sonde: string }) => x.sonde)).toEqual(["e2e-visite/retouche.spec.ts"]);
    expect(sondesConcernees({ modifies: ["e2e-visite/autre.spec.ts"], fichiersDeSonde, importes }).map((x: { sonde: string }) => x.sonde)).toEqual(["e2e-visite/autre.spec.ts"]);
    expect(fermeture("a", new Map([["a", ["b"]], ["b", ["c"]]]), new Set(), 1)).toEqual(new Set(["a", "b"]));
  });
});
