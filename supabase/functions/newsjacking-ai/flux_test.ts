// Recherche d'actus lue en flux (28/11/2026) : les actus terminées et les
// recherches lancées partent à l'écran avant la fin de la réponse.
//
// Lancer : deno test --no-check --no-lock supabase/functions/newsjacking-ai/flux_test.ts

import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { actusCompletes, lireFluxRecherche } from "./flux.ts";
import { completerAvecChaudes, cultureSansLien, garantirSecteur, ecarterHorsActu, garderActusFraiches, actusDeSecours, cleEvenement, famillesDe, normaliserActus, unParEvenement } from "./sources.ts";
import { construireConsigne, axesAuHasard, axesDuMoment } from "./consigne.ts";
import { pageDArchives, pageSansArticle } from "../_shared/perplexity.ts";

const flux = (evenements: unknown[]) =>
  new Response(evenements.map((e) => `event: x\ndata: ${JSON.stringify(e)}\n\n`).join("")).body!;

Deno.test("actusCompletes : rend seulement les actus entièrement écrites", () => {
  const debut = 'Voici.\n{"actus":[{"titre":"A","resume":"un } piège \\" dans le texte"},{"titre":"B","faits_cles":["x"]},{"titre":"C","res';
  assertEquals(actusCompletes(debut).map((a) => a.titre), ["A", "B"]);
  assertEquals(actusCompletes('{"actus":[').length, 0);
  assertEquals(actusCompletes("pas de json").length, 0);
  // Un objet après la fin du tableau n'est pas une actu.
  assertEquals(actusCompletes('{"actus":[{"titre":"A"}],"autre":{"titre":"Z"}}').map((a) => a.titre), ["A"]);
});

Deno.test("lireFluxRecherche : reconstruit les blocs, signale recherches et texte", async () => {
  const requetes: string[] = [];
  const textes: string[] = [];
  let blocsVus = 0;
  const data = await lireFluxRecherche(flux([
    { type: "message_start", message: { usage: { input_tokens: 100, output_tokens: 1 } } },
    { type: "content_block_start", index: 0, content_block: { type: "server_tool_use", id: "s1", name: "web_search", input: {} } },
    { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: '{"query":"actu de la' } },
    { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: ' semaine"}' } },
    { type: "content_block_stop", index: 0 },
    { type: "content_block_start", index: 1, content_block: { type: "web_search_tool_result", tool_use_id: "s1", content: [{ type: "web_search_result", url: "https://lemonde.fr/a", page_age: "2 days ago" }] } },
    { type: "content_block_stop", index: 1 },
    { type: "content_block_start", index: 2, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 2, delta: { type: "text_delta", text: '{"actus":[{"titre":"A"}' } },
    { type: "content_block_delta", index: 2, delta: { type: "citations_delta", citation: { url: "https://lemonde.fr/a" } } },
    { type: "content_block_delta", index: 2, delta: { type: "text_delta", text: "]}" } },
    { type: "content_block_stop", index: 2 },
    { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 50 } },
    { type: "message_stop" },
  ]), { onRequete: (r) => requetes.push(r), onTexte: (t, blocs) => { textes.push(t); blocsVus = blocs.length; } });

  assertEquals(requetes, ["actu de la semaine"]);
  assertEquals(textes.at(-1), '{"actus":[{"titre":"A"}]}');
  assertEquals(blocsVus, 3); // le résultat de recherche est visible pendant l'écriture
  assertEquals(data.stop_reason, "end_turn");
  assertEquals(data.usage, { input_tokens: 100, output_tokens: 50 });
  assertEquals(data.content.map((b: { type: string }) => b.type), ["server_tool_use", "web_search_tool_result", "text"]);
  assertEquals(data.content[0].input, { query: "actu de la semaine" });
  assertEquals(data.content[2].citations.length, 1);
});

Deno.test("lireFluxRecherche : un flux coupé ou en erreur n'est jamais pris pour une réponse", async () => {
  await assertRejects(() => lireFluxRecherche(flux([{ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }])));
  await assertRejects(() => lireFluxRecherche(flux([{ type: "error", error: { type: "overloaded_error" } }])));
});

Deno.test("garderActusFraiches : écarte ce qui a plus de 3 semaines, garde le sans-date", () => {
  const maintenant = new Date("2026-11-28T10:00:00Z").getTime();
  const { gardees, retirees } = garderActusFraiches([
    { titre: "Cette semaine", date_publication: "2026-11-24" },
    { titre: "Janvier", date_publication: "2026-01-01" },
    { titre: "Septembre", date_publication: "2026-09-25" },
    { titre: "Sans date" },
    { titre: "Limite", date_publication: "2026-11-08" },
  ], 21, maintenant);
  assertEquals(gardees.map((a) => a.titre), ["Cette semaine", "Sans date", "Limite"]);
  assertEquals(retirees.length, 2);
});

Deno.test("actusDeSecours : remet les actus chaudes, sans évènement ni lien déjà vu", () => {
  const secours = actusDeSecours([
    { titre: "Polémique", resume: "R", source: "Le Monde", source_url: "https://lemonde.fr/a", date_publication: "2026-11-26" },
    { titre: "Webinaire", resume: "R", source_url: "https://x.fr/w" },
    { titre: "Déjà vue", resume: "R", source_url: "https://Vu.fr/a" },
  ], (t) => /webinaire/i.test(t), ["https://vu.fr/a"], (t) => t);
  assertEquals(secours.map((a) => a.titre), ["Polémique"]);
  assertEquals(secours[0].angle_mode, "reaction");
  assertEquals(secours[0].date_publication, "2026-11-26");
});

Deno.test("consigne par défaut : part du grand public, plus de micro-phénomènes ni de quota de pont fort", () => {
  const base = {
    brandingContext: "PROFIL", universe: { univers_emotionnel: ["confiance"], moments_de_vie_cible: ["lancement"], valeurs_combat: ["éthique"], themes_lifestyle: [] },
    nicheLabel: "communication", cibleRaw: "indépendantes", combatCause: "com' éthique", activityRaw: "communication", monthLabel: "novembre 2026",
    hotNews: [{ titre: "Sortie du film", resume: "R", source: "Télérama", source_url: "https://telerama.fr/f" }],
    intentVibeLabels: [], intentCustom: "", macroMode: false, scoopMode: false,
    pickedAxes: axesDuMoment("novembre 2026").slice(0, 3), nicheQueries: ["q1", "q2", "q3"], excludedUrls: ["https://deja.fr/a"],
  };
  const consigne = construireConsigne(base);
  for (const attendu of ["DONT TOUT LE MONDE PARLE", "TOUT LE MONDE EN PARLE", "CE QUI N'EST PAS UNE ACTU", "Idéalement 4 actus \"globale\"", "Lance chaque recherche TELLE QUELLE", "est \"niche\", même publiée par un grand média", "MATIÈRE PREMIÈRE", "novembre 2026", "https://deja.fr/a", "https://telerama.fr/f"]) {
    if (!consigne.includes(attendu)) throw new Error(`absent de la consigne : ${attendu}`);
  }
  for (const interdit of ["MICRO-PHÉNOMÈNES", "⌈N×2/3⌉", "France 2026\"", "q3"]) {
    if (consigne.includes(interdit)) throw new Error(`encore dans la consigne : ${interdit}`);
  }
  // Le mode « actu choc » garde sa consigne propre.
  const scoop = construireConsigne({ ...base, scoopMode: true });
  if (!scoop.includes("ACTU CHOC À REBONDIR") || scoop.includes("RECHERCHES SECTEUR")) throw new Error("consigne scoop altérée");
});

Deno.test("unParEvenement : une seule actu par évènement, la première écrite, même en cours de route", () => {
  const actus = [
    { titre: "Grève nationale", evenement: "Mouvement social vie chère" },
    { titre: "Sortie du film", evenement: "film de la semaine" },
    { titre: "Lycéens exclus", evenement: "mouvement social, vie chère !" },
    { titre: "Sans évènement nommé" },
    { titre: "Autre sans évènement" },
  ];
  const { gardees, retirees } = unParEvenement(actus);
  assertEquals(gardees.map((a) => a.titre), ["Grève nationale", "Sortie du film", "Sans évènement nommé", "Autre sans évènement"]);
  assertEquals(retirees.length, 1);
  // Montrées une à une pendant la recherche : même résultat que la liste finale.
  const vus = new Set<string>();
  const enDirect = actus.flatMap((a) => unParEvenement([a], vus).gardees);
  assertEquals(enDirect.map((a) => a.titre), gardees.map((a) => a.titre));
  assertEquals(cleEvenement("  Élections à l'école "), "elections a l ecole");
});

Deno.test("variété : 3 axes au hasard (la culture n'est plus d'office), familles lues et comptées", () => {
  const axes = axesDuMoment("novembre 2026");
  for (let i = 0; i < 20; i++) {
    const pris = axesAuHasard(axes);
    assertEquals(pris.length, 3);
    assertEquals(new Set(pris.map((a) => a.id)).size, 3);
  }
  const normales = normaliserActus([{ titre: "A", famille: "culture", evenement: "x".repeat(200) }, { titre: "B", famille: "inventée" }], (t) => t);
  assertEquals(normales[0].famille, "culture");
  assertEquals(normales[0].evenement.length, 80);
  assertEquals(normales[1].famille, undefined);
  assertEquals(famillesDe([{ famille: "societe" }, { famille: "societe" }, { famille: "culture" }, {}]), "societe 2, culture 1, ? 1");
  const consigne = construireConsigne({
    brandingContext: "PROFIL", universe: { univers_emotionnel: [], moments_de_vie_cible: [], valeurs_combat: [], themes_lifestyle: [] },
    nicheLabel: "communication", cibleRaw: "", combatCause: "", activityRaw: "", monthLabel: "novembre 2026", hotNews: [],
    intentVibeLabels: [], intentCustom: "", macroMode: false, scoopMode: false, pickedAxes: axesAuHasard(axes), nicheQueries: ["q1", "q2"], excludedUrls: [],
  });
  for (const attendu of ["VARIÉTÉ — GARDE-FOU N°4", "UNE SEULE actu par \"evenement\"", "\"famille\": \"societe\" | \"culture\"", "au moins 3 familles différentes"]) {
    if (!consigne.includes(attendu)) throw new Error(`absent de la consigne : ${attendu}`);
  }
});

Deno.test("garantirSecteur : une actu « Mon secteur » prend la place d'une piste, sans doublon ; rien si déjà là", () => {
  const g = (t: string, lien = "piste") => ({ titre: t, type: "globale", lien, source_url: `https://m.fr/${t}` });
  const actus = [{ ...g("inflation", "direct"), titre: "Inflation novembre chiffres Insee" }, g("recession", "direct"), g("hiphop"), g("petition"), g("jupiter")];
  const secteur = [
    { titre: "Inflation novembre chiffres publiés", resume: "R", source: "S", source_url: "https://m.fr/autre" },
    { titre: "Meta change les règles des publicités politiques", resume: "R", source: "CB News", source_url: "https://cbnews.fr/a", date_publication: "2026-11-27" },
    { titre: "Les agences de communication recrutent moins", resume: "R", source: "Stratégies", source_url: "https://strategies.fr/b" },
  ];
  const sortie = garantirSecteur(actus, secteur, 1, (t) => t);
  assertEquals(sortie.length, 5);
  assertEquals(sortie.filter((a) => a.type === "niche").map((a) => a.source_url), ["https://cbnews.fr/a"]);
  assertEquals(sortie[4].type, "niche"); // la dernière piste (le film) a laissé sa place
  assertEquals(sortie[4].pertinence.includes("ton"), true);
  // Déjà une actu niche : rien ne change. Liste courte : on ajoute au bout.
  assertEquals(garantirSecteur([...actus.slice(0, 4), { ...g("x"), type: "niche" }], secteur, 1, (t) => t).filter((a) => a.type === "niche").length, 1);
  assertEquals(garantirSecteur(actus.slice(0, 2), secteur, 5, (t) => t).length, 4);
  assertEquals(garantirSecteur(actus, [], 1, (t) => t), actus);
});

Deno.test("consigne : actus de secteur fournies, mode « Mon secteur » seul, culture seulement avec un lien", () => {
  const base = {
    brandingContext: "PROFIL", universe: { univers_emotionnel: [], moments_de_vie_cible: [], valeurs_combat: [], themes_lifestyle: [] },
    nicheLabel: "communication", cibleRaw: "", combatCause: "", activityRaw: "", monthLabel: "novembre 2026", hotNews: [],
    intentVibeLabels: [], intentCustom: "", macroMode: false, scoopMode: false, pickedAxes: axesDuMoment("novembre 2026").slice(0, 3), nicheQueries: ["q1"], excludedUrls: [],
  };
  const secteur = [{ titre: "Meta change les règles", resume: "R", source: "CB News", source_url: "https://cbnews.fr/a" }];
  const avec = construireConsigne({ ...base, sectorNews: secteur });
  for (const attendu of ["ACTUS DE SON SECTEUR CETTE SEMAINE", "https://cbnews.fr/a", "Garde 1 ou 2", "n'entre que si tu sais la relier"]) {
    if (!avec.includes(attendu)) throw new Error(`absent : ${attendu}`);
  }
  if (avec.includes("Au moins 1 actu de famille")) throw new Error("la culture est encore imposée");
  const seul = construireConsigne({ ...base, sectorNews: [], secteurSeul: true });
  for (const attendu of ["RECHERCHE « MON SECTEUR » SEULEMENT", "TOUS de type=\"niche\"", "ne s'appliquent pas"]) {
    if (!seul.includes(attendu)) throw new Error(`absent (secteur seul) : ${attendu}`);
  }
  if (construireConsigne(base).includes("SECTEUR CETTE SEMAINE")) throw new Error("bloc secteur sans actu");
});

Deno.test("liens : évènement et accueil écartés, archives gardées et signalées au modèle", () => {
  for (const url of ["https://www.aacc.fr/evenement/semaine-de-la-communication-2026/", "https://site.fr/agenda", "https://site.fr/events/salon"]) {
    assertEquals(pageSansArticle(url), true, url);
  }
  for (const url of ["https://www.afp.com/fr/node/3854213", "https://www.franceinfo.fr/societe/un-evenement-inattendu_1.html", "https://www.20minutes.fr/archives/2026/11-27", "https://www.e-marketing.fr/", "pas une adresse", undefined]) {
    assertEquals(pageSansArticle(url), false, String(url));
  }
  // Page d'accueil : écartée seulement au tri final.
  assertEquals(pageSansArticle("https://www.e-marketing.fr/", true), true);
  assertEquals(pageSansArticle("https://www.e-marketing.fr/article-1", true), false);
  // Archives du jour : jamais écartées (le 29/11, cela vidait toutes les pistes), seulement signalées.
  for (const url of ["https://www.20minutes.fr/archives/2026/11-27", "https://www.tf1info.fr/archives/2026/11-28/", "https://www.lemonde.fr/en/archives-du-monde/08-11-2026/", "https://www.bfmtv.com/archives/2026-11-28/"]) {
    assertEquals(pageDArchives(url), true, url);
    assertEquals(pageSansArticle(url, true), false, url);
  }
  assertEquals(pageDArchives("https://www.lemonde.fr/culture/article/2026/11/08/notre-salut_1.html"), false);
  const consigne = construireConsigne({
    brandingContext: "PROFIL", universe: { univers_emotionnel: [], moments_de_vie_cible: [], valeurs_combat: [], themes_lifestyle: [] },
    nicheLabel: "communication", cibleRaw: "", combatCause: "", activityRaw: "", monthLabel: "novembre 2026",
    hotNews: [{ titre: "Concert interdit", resume: "R", source: "20 Minutes", source_url: "https://www.20minutes.fr/archives/2026/11-27" }, { titre: "Grève", resume: "R", source: "AFP", source_url: "https://www.afp.com/fr/node/1" }],
    intentVibeLabels: [], intentCustom: "", macroMode: false, scoopMode: false, pickedAxes: axesDuMoment("novembre 2026").slice(0, 3), nicheQueries: ["q1", "q2"], excludedUrls: [],
  });
  assertEquals(consigne.split("⚠️ lien = page d'archives du jour").length - 1, 1);
});

Deno.test("5 actus : une actu grand public sans pont strict reste, en piste de réaction", () => {
  const consigne = construireConsigne({
    brandingContext: "PROFIL", universe: { univers_emotionnel: [], moments_de_vie_cible: [], valeurs_combat: [], themes_lifestyle: [] },
    nicheLabel: "communication", cibleRaw: "", combatCause: "", activityRaw: "", monthLabel: "novembre 2026",
    hotNews: [{ titre: "T", resume: "R", source: "S", source_url: "https://lemonde.fr/a" }],
    intentVibeLabels: [], intentCustom: "", macroMode: false, scoopMode: false,
    pickedAxes: axesDuMoment("novembre 2026").slice(0, 3), nicheQueries: ["q1", "q2"], excludedUrls: [],
  });
  for (const attendu of ["VISE 5 sujets", 'lien="piste"', "NE LA JETTE PAS", '"lien": "direct" | "piste"', "Complète jusqu'à 5"]) {
    if (!consigne.includes(attendu)) throw new Error(`absent de la consigne : ${attendu}`);
  }
  for (const interdit of ["NE RENVOIE PAS le sujet", "si \"fragile\", jette", "qualité avant quantité"]) {
    if (consigne.includes(interdit)) throw new Error(`encore dans la consigne : ${interdit}`);
  }
  const [piste, direct, niche] = normaliserActus([
    { titre: "A", lien: "piste", type: "globale" },
    { titre: "B", lien: "direct", type: "globale" },
    { titre: "C", lien: "piste", type: "niche" },
  ], (t) => t);
  assertEquals(piste.angle_mode, "reaction");
  assertEquals(direct.angle_mode, undefined);
  assertEquals(niche.angle_mode, undefined);
});

Deno.test("ecarterHorsActu : dit ce qu'il retire et pourquoi", () => {
  const r = ecarterHorsActu([
    { titre: "Un film sort", resume: "R", source_url: "https://lemonde.fr/culture/article/film" },
    { titre: "Webinaire de rentrée", resume: "R", source_url: "https://site.fr/a" },
    { titre: "Actu secteur", resume: "R", source_url: "https://e-marketing.fr/" },
  ], [/\bwebinaires?\b/i], (u) => typeof u === "string" && new URL(u).pathname === "/");
  assertEquals(r.gardees.length, 1);
  assertEquals(r.retirees.length, 2);
  if (!r.retirees[0].includes("webinaires?") || !r.retirees[1].includes("page https://e-marketing.fr/")) throw new Error(`raisons illisibles : ${r.retirees.join(" | ")}`);
});

Deno.test("completerAvecChaudes : jusqu'à 5, jamais le même lien, le même sujet ni une page d'accueil", () => {
  const gardees = [
    { titre: "L'inflation ralentit à 2,9 % en novembre", evenement: "inflation novembre insee", source_url: "https://ouest-france.fr/a" },
    { titre: "83 % des actifs aiment leur travail", evenement: "étude rapport au travail", source_url: "https://presseagence.fr/b" },
  ];
  const secours = [
    { titre: "Inflation : le ralentissement de novembre confirmé", source_url: "https://lemonde.fr/c" },
    { titre: "83 % des actifs", source_url: "https://presseagence.fr/b" },
    { titre: "La France entre en récession", source_url: "https://www.cbnews.fr/" },
    { titre: "Le Goncourt des lycéens décerné", source_url: "https://franceinfo.fr/d" },
    { titre: "Nouvelle mobilisation contre la vie chère", source_url: "https://france24.com/e" },
    { titre: "Un album surprise affole les écoutes", source_url: "https://telerama.fr/f" },
    { titre: "Une sixième actu", source_url: "https://lefigaro.fr/g" },
  ];
  const accueil = (u: unknown) => typeof u === "string" && new URL(u).pathname === "/";
  const liste = completerAvecChaudes(gardees, secours, 5, accueil);
  assertEquals(liste.map((a) => a.source_url), ["https://ouest-france.fr/a", "https://presseagence.fr/b", "https://franceinfo.fr/d", "https://france24.com/e", "https://telerama.fr/f"]);
  assertEquals(liste[2].evenement, "Le Goncourt des lycéens décerné");
  // Liste déjà pleine : rien n'est ajouté. Liste vide : le filet d'avant reste vrai.
  assertEquals(completerAvecChaudes(liste, secours, 5, accueil).length, 5);
  assertEquals(completerAvecChaudes([], secours.slice(3, 5), 5, accueil).length, 2);
});

Deno.test("consigne : un sujet de secteur sans adresse d'article ne compte pas", () => {
  const consigne = construireConsigne({
    brandingContext: "PROFIL", universe: { univers_emotionnel: [], moments_de_vie_cible: [], valeurs_combat: [], themes_lifestyle: [] },
    nicheLabel: "communication", cibleRaw: "", combatCause: "", activityRaw: "", monthLabel: "novembre 2026", hotNews: [],
    intentVibeLabels: [], intentCustom: "", macroMode: false, scoopMode: false,
    pickedAxes: axesDuMoment("novembre 2026").slice(0, 3), nicheQueries: ["q1", "q2"], excludedUrls: [],
  });
  for (const attendu of ["URL EXACTE de l'ARTICLE", "un évènement professionnel n'est jamais une actu", "ne compte pas dans tes 5"]) {
    if (!consigne.includes(attendu)) throw new Error(`absent de la consigne : ${attendu}`);
  }
});

Deno.test("cultureSansLien : un film en piste part, un film relié au métier reste", () => {
  assertEquals(cultureSansLien({ titre: "Robert Pattinson devient le prochain James Bond", resume: "R", type: "globale", angle_mode: "reaction" }), true);
  assertEquals(cultureSansLien({ titre: "Jupiter", famille: "culture", lien: "piste", type: "globale" }), true);
  assertEquals(cultureSansLien({ titre: "Jupiter", famille: "culture", lien: "direct", type: "globale" }), false);
  assertEquals(cultureSansLien({ titre: "La France entre en récession", famille: "quotidien", lien: "piste", type: "globale" }), false);
  assertEquals(cultureSansLien({ titre: "Le marché du film publicitaire", type: "niche" }), false);
});
