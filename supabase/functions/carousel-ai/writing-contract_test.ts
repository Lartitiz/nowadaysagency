import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { photoReadingContract, buildCarouselWritingSystem, carouselStructureGuide } from "./writing-contract.ts";
import { photoWritingPrompt, mixWritingPrompt, textWritingPrompt, NEWS_WRITING, PHOTO_LAYOUT_AFTER_WRITING } from "./variant-writing.ts";

Deno.test("contrat : voix et données transmises, aucune persona imposée", () => {
  const prompt = buildCarouselWritingSystem("VOIX_VALIDÉE : vouvoiement, humour sec", true, "IDENTITÉ_WEB_DESIGNER", "CLARTÉ_SOURCE");
  for (const value of ["VOIX_VALIDÉE", "IDENTITÉ_WEB_DESIGNER", "CLARTÉ_SOURCE", "humour", "nuances", "longueur", "cta"]) assert(prompt.includes(value), value);
  assert(!prompt.includes("ton Nowadays"));
});

for (const kind of ["text", "photo", "mix"]) Deno.test(`continuité : plan d'ensemble et liens transmis au rédacteur ${kind}`, () => {
  const body = { carousel_type: kind, subject: "SUJET", slide_count: 4 };
  const prompt = kind === "text" ? textWritingPrompt(body, false, "")
    : kind === "photo" ? photoWritingPrompt(body, false, "") : mixWritingPrompt(body, false, "", "");
  for (const instruction of ["Construis d'abord le propos entier", "ce qu'elle reprend de la précédente", "sans fabriquer de causalité", "comme un texte continu", "structure confirmée reste prioritaire"]) assert(prompt.includes(instruction), instruction);
});

for (const type of ["tips", "tutoriel", "prise_de_position", "mythe_realite", "storytelling", "etude_de_cas", "checklist", "comparatif", "before_after", "promo", "coulisses", "photo_dump", "text"]) {
  Deno.test(`structure conservée sans scénario fabriqué : ${type}`, () => {
    const guide = carouselStructureGuide(type);
    assert(guide.length > 80);
    assert(guide.includes("structure confirmée"));
    for (const invented of ["Voici ce qui change tout", "j'ai testé les deux", "la leçon universelle", "[Prénom]", "[durée]"]) assert(!guide.includes(invented));
  });
}

for (const linkedIn of [false, true]) for (const kind of ["photo", "mix"]) {
  Deno.test(`format ${kind}, LinkedIn=${linkedIn} : contraintes et contexte conservés`, () => {
    const body = { subject: "SUJET_FIXÉ", subject_details: "DÉTAIL", photo_description: "PHOTO_FOND", carousel_type: kind, slide_count: 4, selected_offer: "OFFRE", editorial_angle: "ANGLE", content_structure: "STRUCTURE", narrative_thread: "FIL", deepening_answers: { voix: "MOTS_FOURNIS" }, slide_structure: [{ type: "text_only", slide_number: 1 }] };
    const p = kind === "photo" ? photoWritingPrompt(body, linkedIn, "STRUCTURE_CONFIRMÉE") : mixWritingPrompt(body, linkedIn, "STRUCTURE_CONFIRMÉE", "DIRECTIVES_TEXTE_FIRST");
    for (const x of ["SUJET_FIXÉ", "DÉTAIL", "PHOTO_FOND", "OFFRE", "ANGLE", "STRUCTURE", "FIL", "MOTS_FOURNIS", "STRUCTURE_CONFIRMÉE", "exactement 1 slides", "photo_index", "caption"]) assert(p.includes(x));
    assertEquals(p.includes("Légende optionnelle"), linkedIn);
    // Photo : la mise en page (gabarits, chiffre, liste, étape, citation) est
    // décidée après l'écriture ; la rédaction ne demande plus ces champs.
    if (kind === "photo") {
      assert(p.includes(PHOTO_LAYOUT_AFTER_WRITING));
      for (const field of ["big_number", "step_number", "points", "attribution", "template,", "Gabarits conservés"]) assert(!p.includes(field), field);
    }
    if (kind === "mix") assert(p.includes("DIRECTIVES_TEXTE_FIRST"));
  });
}

Deno.test("mix texte-first : pas de ratio photo contradictoire", () => {
  const p = mixWritingPrompt({ text_first: true }, false, "", "");
  assert(p.includes("pas de ratio imposé"));
  assert(!p.includes("au moins la moitié"));
});

Deno.test("actualité : source et opinion sans désaccord fabriqué", () => {
  assert(NEWS_WRITING.includes("sa source (média, date) se nomme dans caption.body"));
  assert(NEWS_WRITING.includes("prends position à partir d'elle"));
});

for (const linkedIn of [false, true]) Deno.test(`texte : choix conservés, canal=${linkedIn ? "LinkedIn" : "Instagram"}`, () => {
  const p = textWritingPrompt({ subject: "SUJET", selected_hook: "MES MOTS", chosen_angle: { title: "ANGLE_VALIDÉ" }, content_structure: "PLAN_VALIDÉ", slide_count: 5, deepening_answers: { faits: "FAITS" } }, linkedIn, "CONFIRMATION");
  for (const x of ["SUJET", "MES MOTS", "ANGLE_VALIDÉ", "PLAN_VALIDÉ", "FAITS", "CONFIRMATION", "exactement 5 slides", "word_count", "visual_schema", "publishing_tip:\"\""]) assert(p.includes(x), x);
  for (const x of ["scène-first", "UNE SEULE histoire", "chaque slide est un temps de ce récit", "positionner l'auteur", "500-800 caractères"]) assert(!p.includes(x), x);
  assertEquals(p.includes("Légende optionnelle"), linkedIn);
});

Deno.test("fil : le contrat exige un plan avant les slides, le test d'inversion et aucune rubrique à part", () => {
  const prompt = buildCarouselWritingSystem("VOIX", false, "IDENTITÉ", "CLARTÉ");
  for (const rule of ["FIL DU CARROUSEL", "champ fil", "inversées sans changer le raisonnement", "fusionne-les", "une page entière est justifiée", "cas de départ reste présent", "rubrique finale annoncée", "Le nombre de slides suit la matière"]) assert(prompt.includes(rule), rule);
  for (const contradiction of ["ARC NARRATIF OBLIGATOIRE", "chaque slide est un temps de ce récit", "UNE SEULE histoire", "suspense obligatoire"]) assert(!prompt.includes(contradiction), contradiction);
  for (const p of [textWritingPrompt({ subject: "S" }, false, ""), photoWritingPrompt({ subject: "S" }, false, ""), mixWritingPrompt({ subject: "S" }, false, "", "")]) assert(p.includes("fil:{arrivee,etapes} en première clé"), "plan fil demandé dans chaque format");
  assert(NEWS_WRITING.includes("reste le sujet jusqu'à la dernière slide"));
  assert(NEWS_WRITING.includes("ne fait pas une slide à part"));
});

Deno.test("photo courte : contrat commun, légende complémentaire et priorités explicites", () => {
  const p = photoReadingContract({carousel_type:"photo"});
  for (const part of ["25 à 40", "caption.body", "2200", "citation exacte", "texte fourni", "passage protégé", "sans elle", "coupe mécanique"]) assert(p.includes(part), part);
  assert(photoWritingPrompt({carousel_type:"photo"},false,"").includes(p));
  for (const body of [{carousel_type:"text"},{carousel_type:"mix"},{carousel_type:"photo",no_overlay:true},{carousel_type:"photo",user_slides:[{text:"Exact"}]}]) assertEquals(photoReadingContract(body), "");
});

Deno.test("prise de position : thèse assumée, émotion partagée, aucune précaution inutile", () => {
  const prompt = buildCarouselWritingSystem("VOIX", false, "IDENTITÉ", "CLARTÉ");
  for (const rule of ["PROFONDEUR ET PRISE DE POSITION", "assume-la en première personne", "norme sociale", "expérience partagée", "Une opinion n'a pas besoin de source", "n'écris ni « sans garantie »", "too much", "sans annonce prudente", "utilise-la en première personne"]) assert(prompt.includes(rule), rule);
  assert(!prompt.includes("ne lui prête pas de peur ni de manque"));
  assert(prompt.includes("nommer une émotion courante que le sujet soulève reste permis"));
});

Deno.test("actualité : fin sur la position, question ouverte en légende, jamais de sondage", () => {
  assert(NEWS_WRITING.includes("va dans caption.cta"));
  assert(NEWS_WRITING.includes("jamais un sondage « oui ou non ? »"));
  assert(!NEWS_WRITING.includes("un oui ou non, un choix entre deux"));
});

Deno.test("actualité : le fait posé vite, la slide suivante dit ce qu'il change (Loom du 30/11/2026)", () => {
  assert(!NEWS_WRITING.includes("Situe les faits nécessaires avant le point de vue"));
  assert(NEWS_WRITING.includes("ce que le fait change ou la question qu'il pose"));
  assert(NEWS_WRITING.includes("pas l'image qui la formule"));
});

Deno.test("actualité : procédure en une phrase, slide 2 avec angle, pas de maxime finale (deuxième passe, 12/12/2026)", () => {
  assert(NEWS_WRITING.includes("une phrase au plus dans le carrousel, jamais une ou plusieurs slides d'explication"));
  assert(NEWS_WRITING.includes("y compris quand un angle est choisi"));
  assert(NEWS_WRITING.includes("jamais sur une maxime qui vaudrait pour n'importe quel sujet"));
});

Deno.test("actualité : la slide 2 s'ouvre sur l'enjeu, la source va en légende (12/12/2026)", () => {
  assert(!NEWS_WRITING.includes("et sa source comme point d'entrée visible"));
  assert(NEWS_WRITING.includes("sa source (média, date) se nomme dans caption.body, jamais entre parenthèses sur les slides"));
  assert(NEWS_WRITING.includes("elle ne s'ouvre jamais sur le fait seul"));
});
